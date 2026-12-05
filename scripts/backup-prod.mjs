// Backs up production: Postgres schema (public only), the auth/storage
// triggers and policies that depend on it, data (public, auth, storage),
// the migration history, and every Storage object's bytes, zipped into one
// backup-<timestamp>.zip under backup/ (gitignored -- it contains real user
// emails, password hashes, and private video files; never commit it).
//
// Uses only read-only credentials, so a leaked env file can expose data but
// never change or destroy production:
//   PROD_BACKUP_DB_URL     Connection string for the `backup_reader` role
//                          (pooler, session mode; user `backup_reader.<ref>`)
//   PROD_SUPABASE_URL      Project API URL
//   PROD_PUBLISHABLE_KEY   Publishable/anon key, used to sign in below
//   PROD_BACKUP_EMAIL      Login of the backup auth user, whose
//   PROD_BACKUP_PASSWORD   app_metadata.backup_reader flag lets it read
//                          every bucket and object (and nothing else extra)
// The role, the flag's Storage policies, and the one-time setup are
// described in supabase/migrations/*_add_backup_reader_role_and_storage_policies.sql
// and scripts/create-backup-user.mjs.
//
// Needs Docker running: pg_dump runs in a postgres:<major> container (see
// PG_DUMP_IMAGE). `supabase db dump` can't be used, because it always runs
// pg_dump with `--role postgres`, which backup_reader can't switch to.
//
// Usage: put the variables in .env.backup.prod at the repo root
// (gitignored, one KEY=value per line) and load it with Node's --env-file:
//   node --env-file=.env.backup.prod scripts/backup-prod.mjs
// Or set them in your PowerShell session with $env:NAME="..." first.
//
// To check whether an existing backup is still fresh instead of making a
// new one, see scripts/check-backup-freshness.mjs. To apply a backup to the
// local stack or staging, see scripts/restore-backup.mjs.

import { spawnSync } from 'node:child_process'
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from 'pg'
import { createClient } from '@supabase/supabase-js'
import {
  dumpManagedSchemaDependents,
  getAppliedMigrations,
  getMigrationHistory,
  getPublicSchemaPrivileges,
  getSupabaseAdminDefaultPrivileges,
  listAllObjects,
  normalizeDump,
  runPowerShell,
} from './lib/backup-restore-shared.mjs'

// Must be at least production's Postgres major version
// (supabase/config.toml [db] major_version).
const PG_DUMP_IMAGE = 'postgres:17'

// Supabase's own migration bookkeeping, excluded the same way
// `supabase db dump` excludes them. The restore leaves the target's copies
// alone (see managedTablesToTruncate).
const EXCLUDED_TABLES = ['auth.schema_migrations', 'storage.migrations', 'supabase_functions.migrations']

function requireEnv(name) {
  const value = process.env[name]
  if (!value) throw new Error(`Missing ${name} environment variable.`)
  return value
}

// Runs pg_dump inside Docker and writes its stdout to outFile. The
// connection string travels as an environment variable (`-e PGDUMP_URL`
// copies it from this process), not as an argument, so it never shows up
// in a process list.
function runPgDump(dbUrl, args, outFile) {
  const fd = openSync(outFile, 'w')
  try {
    const result = spawnSync(
      'docker',
      ['run', '--rm', '-e', 'PGDUMP_URL', PG_DUMP_IMAGE, 'sh', '-c', 'exec pg_dump "$PGDUMP_URL" "$@"', 'sh', ...args],
      { stdio: ['ignore', fd, 'inherit'], env: { ...process.env, PGDUMP_URL: dbUrl } },
    )
    if (result.error) throw new Error(`Could not start Docker (is it running?): ${result.error.message}`)
    if (result.status !== 0) throw new Error(`pg_dump exited with code ${result.status}`)
  } finally {
    closeSync(fd)
  }
}

function dumpTo(dbUrl, args, outFile) {
  runPgDump(dbUrl, args, outFile)
  writeFileSync(outFile, normalizeDump(readFileSync(outFile, 'utf8')))
}

// Returns { [path]: contentType } for the bucket. The restore has to send
// each file's real type back on upload: without one, storage-js labels it
// text/plain, which sign-videos' allowed_mime_types rejects.
async function downloadBucket(supabase, bucket, bucketDir) {
  const contentTypes = {}
  for (const { path, mimetype } of await listAllObjects(supabase, bucket)) {
    const { data: blob, error: downloadError } = await supabase.storage.from(bucket).download(path)
    if (downloadError) throw new Error(`Failed to download ${bucket}/${path}: ${downloadError.message}`)
    const contentType = mimetype || blob.type
    if (!contentType) throw new Error(`No content type recorded for ${bucket}/${path}`)
    contentTypes[path] = contentType
    const destPath = join(bucketDir, path)
    mkdirSync(join(destPath, '..'), { recursive: true })
    writeFileSync(destPath, Buffer.from(await blob.arrayBuffer()))
    console.log(`Downloaded ${bucket}/${path} (${contentType})`)
  }
  return contentTypes
}

async function downloadStorage(tmp, supabaseUrl, publishableKey, email, password) {
  const supabase = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: true },
  })
  const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
  if (signInError) throw new Error(`Backup user sign-in failed: ${signInError.message}`)

  try {
    const storageDir = join(tmp, 'storage')
    mkdirSync(storageDir, { recursive: true })
    const { data: buckets, error: listBucketsError } = await supabase.storage.listBuckets()
    if (listBucketsError) throw new Error(`Failed to list buckets: ${listBucketsError.message}`)
    const contentTypes = {}
    for (const bucket of buckets) {
      contentTypes[bucket.name] = await downloadBucket(supabase, bucket.name, join(storageDir, bucket.name))
    }
    return { buckets: buckets.map((bucket) => bucket.name), contentTypes }
  } finally {
    // Revokes this session's refresh token and stops the refresh timer,
    // which would otherwise keep the process alive.
    await supabase.auth.signOut({ scope: 'local' })
  }
}

async function backup(tmp, timestamp) {
  const dbUrl = requireEnv('PROD_BACKUP_DB_URL')
  const supabaseUrl = requireEnv('PROD_SUPABASE_URL')
  const publishableKey = requireEnv('PROD_PUBLISHABLE_KEY')
  const email = requireEnv('PROD_BACKUP_EMAIL')
  const password = requireEnv('PROD_BACKUP_PASSWORD')

  const client = new Client({ connectionString: dbUrl })
  await client.connect()
  try {
    // Read before and after everything else: the restore replays this
    // history verbatim, so it has to describe the same schema the dumps
    // captured, not one a deploy landed on mid-backup.
    console.log('Recording migration history...')
    const migrationHistory = await getMigrationHistory(client)

    console.log('Dumping schema (public only)...')
    dumpTo(dbUrl, ['--schema-only', '--quote-all-identifiers', '-n', 'public'], join(tmp, 'schema.sql'))

    console.log('Recording public schema owner and grants...')
    const publicSchema = await getPublicSchemaPrivileges(client)
    const supabaseAdminDefaultPrivileges = await getSupabaseAdminDefaultPrivileges(client)

    console.log('Dumping auth/storage triggers and policies...')
    writeFileSync(join(tmp, 'cross-schema.sql'), await dumpManagedSchemaDependents(client))

    console.log('Dumping data (public, auth, storage)...')
    dumpTo(
      dbUrl,
      [
        '--data-only',
        '--quote-all-identifiers',
        // INSERT statements, not COPY ... FROM stdin: the restore runs this
        // file through node-postgres, which can't feed COPY's inline data.
        '--column-inserts',
        // pg_read_all_data doesn't cover large objects; none are used.
        '--no-large-objects',
        ...['public', 'auth', 'storage'].flatMap((schema) => ['-n', schema]),
        ...EXCLUDED_TABLES.flatMap((table) => ['--exclude-table', table]),
      ],
      join(tmp, 'data.sql'),
    )

    console.log('Downloading storage files...')
    const { buckets, contentTypes } = await downloadStorage(tmp, supabaseUrl, publishableKey, email, password)

    const prodMigrations = migrationHistory.map((row) => row.version)
    const after = await getAppliedMigrations(client)
    if (after.join() !== prodMigrations.join()) {
      throw new Error('Production migrations changed while the backup was running -- run it again.')
    }

    writeFileSync(join(tmp, 'migrations.json'), JSON.stringify(migrationHistory, null, 2))
    const manifest = { createdAt: new Date().toISOString(), prodMigrations, buckets, contentTypes, publicSchema, supabaseAdminDefaultPrivileges }
    writeFileSync(join(tmp, 'manifest.json'), JSON.stringify(manifest, null, 2))
  } finally {
    await client.end()
  }

  mkdirSync('backup', { recursive: true })
  const archivePath = join('backup', `backup-${timestamp}.zip`)
  console.log(`Zipping into ${archivePath}...`)
  runPowerShell(`Compress-Archive -Path '${tmp}\\*' -DestinationPath '${archivePath}' -Force`)
  console.log(`Backup complete: ${archivePath}`)
}

async function main() {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  const tmp = mkdtempSync(join(tmpdir(), 'bslflash-backup-'))
  // data.sql holds real emails and password hashes, so the temp copy is
  // removed whether or not the backup succeeds.
  try {
    await backup(tmp, timestamp)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
