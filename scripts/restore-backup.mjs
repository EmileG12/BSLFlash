// Restores a production backup (see scripts/backup-prod.mjs) onto either
// the local Docker Supabase stack or the staging project. This is a full
// overwrite, not a merge: it empties the `public` schema and rebuilds it from
// the archive's schema.sql, recreates the auth/storage triggers and
// policies that depend on it, truncates and reloads auth/storage DATA
// (their DDL stays untouched -- the `postgres` role doesn't own those
// schemas on a hosted project, and recreating it could break the
// GoTrue/Storage containers), replaces the migration history with prod's,
// and makes every bucket's files match the archive. Both targets use the
// exact same sequence; only where connection info comes from, and the word
// you type to confirm, differ.
//
// This also means a prod restore replaces your current migrations with
// whatever prod had at backup time -- if the target has migrations the
// backup doesn't know about, you'll be warned and have to type ROLLBACK to
// proceed, confirming you mean to roll that schema work back. Because the
// migration history is replaced too, the next `supabase db push` re-applies
// them.
//
// Usage:
//   node scripts/restore-backup.mjs local backup/<file>.zip
//   node scripts/restore-backup.mjs staging backup/<file>.zip
//
// `local` auto-detects connection info via `supabase status`. `staging`
// reads these env vars -- never paste their values to anyone:
//   STAGING_DB_URL, STAGING_SUPABASE_URL, STAGING_SERVICE_ROLE_KEY
// Put them in .env.backup.staging at the repo root (gitignored) and load it
// with Node's --env-file flag, or set them in your shell with $env:...:
//   node --env-file=.env.backup.staging scripts/restore-backup.mjs staging backup/<file>.zip

import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { Client } from 'pg'
import { createClient } from '@supabase/supabase-js'
import {
  clearOwnDefaultPrivileges,
  emptyPublicSchema,
  getSupabaseAdminDefaultPrivileges,
  resetPublicSchemaPrivileges,
  getLocalStackConfig,
  getEnvConnection,
  getAppliedMigrations,
  diffMigrations,
  dropManagedSchemaPolicies,
  listAllObjects,
  managedTablesToTruncate,
  promptTyped,
  tablesBlockedForRestore,
  closePrompts,
  replaceMigrationHistory,
  runPowerShell,
} from './lib/backup-restore-shared.mjs'

function walkFiles(dir) {
  const results = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) results.push(...walkFiles(full))
    else results.push(full)
  }
  return results
}

function exists(path) {
  try {
    statSync(path)
    return true
  } catch {
    return false
  }
}

function archiveObjectPaths(bucketDir) {
  if (!exists(bucketDir)) return []
  return walkFiles(bucketDir).map((file) => relative(bucketDir, file).replace(/\\/g, '/'))
}

// Must run before the database step: the Storage API finds objects through
// their storage.objects rows, so once those are truncated and replaced with
// prod's, the target's own files become invisible to it and can never be
// deleted.
async function removeFilesNotInArchive(supabase, archivePathsByBucket) {
  const { data: buckets, error } = await supabase.storage.listBuckets()
  if (error) throw new Error(`Failed to list buckets: ${error.message}`)

  for (const bucket of buckets) {
    const keep = new Set(archivePathsByBucket.get(bucket.name) ?? [])
    const doomed = (await listAllObjects(supabase, bucket.name))
      .map((object) => object.path)
      .filter((path) => !keep.has(path))
    for (let i = 0; i < doomed.length; i += 100) {
      const batch = doomed.slice(i, i + 100)
      const { error: removeError } = await supabase.storage.from(bucket.name).remove(batch)
      if (removeError) throw new Error(`Failed to remove files from ${bucket.name}: ${removeError.message}`)
    }
    if (doomed.length > 0) {
      console.log(`Removed ${doomed.length} file(s) from ${bucket.name} that aren't in the archive`)
    }
  }
}

async function restoreDatabase(client, archive) {
  await client.query('begin')
  try {
    console.log('Emptying and rebuilding the public schema...')
    await dropManagedSchemaPolicies(client)
    // The schema itself is kept (only its contents are dropped), so its
    // default privileges survive -- including supabase_admin's, which
    // `postgres` couldn't recreate. Its owner and grants, and the
    // restoring role's own default privileges, are reset to prod's; the
    // restore adds no grants of its own.
    await emptyPublicSchema(client)
    await resetPublicSchemaPrivileges(client, archive.publicSchema)
    await clearOwnDefaultPrivileges(client)
    await client.query(archive.schemaSql)

    console.log('Recreating auth/storage triggers and policies...')
    await client.query(archive.crossSchemaSql)

    console.log('Truncating auth/storage data...')
    const tables = await managedTablesToTruncate(client, archive.dataSql)
    if (tables.length > 0) {
      await client.query(`truncate ${tables.join(', ')} cascade`)
    }

    console.log('Loading data...')
    await client.query('set session_replication_role = replica')
    await client.query(archive.dataSql)
    await client.query('set session_replication_role = default')

    console.log('Replacing migration history...')
    await replaceMigrationHistory(client, archive.migrationHistory)

    await client.query('commit')
  } catch (error) {
    await client.query('rollback').catch(() => {})
    throw error
  }
}

async function restore(mode, archivePath, tmp) {
  console.log(`Extracting ${archivePath}...`)
  runPowerShell(`Expand-Archive -Path '${archivePath}' -DestinationPath '${tmp}' -Force`)

  const manifest = JSON.parse(readFileSync(join(tmp, 'manifest.json'), 'utf8'))
  const archive = {
    schemaSql: readFileSync(join(tmp, 'schema.sql'), 'utf8'),
    crossSchemaSql: readFileSync(join(tmp, 'cross-schema.sql'), 'utf8'),
    dataSql: readFileSync(join(tmp, 'data.sql'), 'utf8'),
    migrationHistory: JSON.parse(readFileSync(join(tmp, 'migrations.json'), 'utf8')),
    publicSchema: manifest.publicSchema,
  }
  if (!archive.publicSchema || !manifest.supabaseAdminDefaultPrivileges) {
    throw new Error('Archive lacks the public schema privilege records (made by an older backup) -- take a new backup.')
  }
  const storageDir = join(tmp, 'storage')
  const archivePathsByBucket = new Map(
    manifest.buckets.map((bucket) => [bucket, archiveObjectPaths(join(storageDir, bucket))]),
  )
  // Checked up front so a bad archive fails before anything on the target
  // changes, not halfway through uploads after the database is replaced.
  for (const [bucket, objectPaths] of archivePathsByBucket) {
    const missing = objectPaths.find((path) => !manifest.contentTypes?.[bucket]?.[path])
    if (missing) throw new Error(`Archive has no content type for ${bucket}/${missing}`)
  }

  const connection = mode === 'local' ? getLocalStackConfig() : getEnvConnection('STAGING')
  const supabase = createClient(connection.supabaseUrl, connection.serviceRoleKey)
  const client = new Client({ connectionString: connection.dbUrl })
  await client.connect()

  try {
    // Before any prompt or change: tables the archive fills but this role
    // can't clear and reload would make the restore fail halfway.
    const blocked = await tablesBlockedForRestore(client, archive.dataSql)
    if (blocked.length > 0) {
      throw new Error(
        `The archive has data for tables this connection can't clear and reload: ${blocked.join(', ')}. ` +
          'Nothing was changed.',
      )
    }

    // The restore can't change supabase_admin's default privileges, so it
    // keeps the target's. Supabase sets them identically on every project;
    // warn if this target's ever differ from prod's.
    const targetAdminPrivileges = await getSupabaseAdminDefaultPrivileges(client)
    if (JSON.stringify(targetAdminPrivileges) !== JSON.stringify(manifest.supabaseAdminDefaultPrivileges)) {
      console.warn(
        [
          `Warning: supabase_admin's default privileges in public on ${mode} differ from prod's, and the ` +
            "restore can't change them (only supabase_admin can). They stay as they are.",
          `  prod:   ${manifest.supabaseAdminDefaultPrivileges.join(' ') || '(none)'}`,
          `  ${mode}: ${targetAdminPrivileges.join(' ') || '(none)'}`,
        ].join('\n'),
      )
    }

    const targetMigrations = await getAppliedMigrations(client)
    const drift = diffMigrations(manifest.prodMigrations, targetMigrations)
    if (drift.length > 0) {
      await promptTyped(
        `Restoring this archive (backed up ${manifest.createdAt}) will roll the schema back, ` +
          `discarding these migrations ${mode} has that the backup doesn't know about:\n` +
          drift.map((version) => `  - ${version}`).join('\n') +
          '\nThis is a real schema rollback, not just a data refresh.',
        'ROLLBACK',
      )
    }

    await promptTyped(
      `This will empty and rebuild the "public" schema, wipe all auth/storage data, and delete every stored file ` +
        `on ${mode} that isn't in the archive, replacing it all with production's backup from ` +
        `${manifest.createdAt}. This cannot be undone.`,
      mode,
    )

    console.log('Removing storage files not in the archive...')
    await removeFilesNotInArchive(supabase, archivePathsByBucket)

    try {
      await restoreDatabase(client, archive)
    } catch (error) {
      throw new Error(
        `Database restore failed and was rolled back, but storage files not in the archive were ` +
          `already deleted -- ${mode} is inconsistent until this restore is re-run.`,
        { cause: error },
      )
    }
  } finally {
    await client.end()
  }

  console.log('Uploading storage files...')
  try {
    for (const [bucket, objectPaths] of archivePathsByBucket) {
      const bucketDir = join(storageDir, bucket)
      for (const objectPath of objectPaths) {
        // Without an explicit type storage-js sends text/plain, which
        // sign-videos' allowed_mime_types rejects.
        const contentType = manifest.contentTypes[bucket][objectPath]
        const { error } = await supabase.storage
          .from(bucket)
          .upload(objectPath, readFileSync(join(bucketDir, objectPath)), { contentType, upsert: true })
        if (error) throw new Error(`Failed to upload ${bucket}/${objectPath}: ${error.message}`)
        console.log(`Uploaded ${bucket}/${objectPath}`)
      }
    }
  } catch (error) {
    throw new Error(
      `The database is already on production's state, but uploading files failed partway -- ` +
        `re-run this restore before using ${mode}.`,
      { cause: error },
    )
  }

  console.log(`Restore to ${mode} complete.`)
}

async function main() {
  const [mode, archivePath] = process.argv.slice(2)
  if (!['local', 'staging'].includes(mode) || !archivePath) {
    console.error('Usage: node scripts/restore-backup.mjs <local|staging> <archive.zip>')
    process.exit(1)
  }

  const tmp = mkdtempSync(join(tmpdir(), 'bslflash-restore-'))
  // The extracted archive holds real emails and password hashes, so it's
  // removed whether or not the restore succeeds.
  try {
    await restore(mode, archivePath, tmp)
  } finally {
    closePrompts()
    rmSync(tmp, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
