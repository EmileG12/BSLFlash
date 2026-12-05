// Checks whether a backup archive (see scripts/backup-prod.mjs) still
// matches a target's current migration state, without touching any data.
// Safe to run anytime -- read-only, no service role key needed.
//
// Usage:
//   node scripts/check-backup-freshness.mjs local backup/<file>.zip
//   node --env-file=.env.backup.staging scripts/check-backup-freshness.mjs staging backup/<file>.zip
//   node --env-file=.env.backup.prod scripts/check-backup-freshness.mjs prod backup/<file>.zip
//
// `local` auto-detects connection info via `supabase status`. `staging`/
// `prod` read STAGING_DB_URL / PROD_BACKUP_DB_URL (the read-only
// backup_reader role, see scripts/backup-prod.mjs), from the gitignored
// .env.backup.<env> file loaded above or from $env:... in your shell --
// never paste their values to anyone.

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from 'pg'
import {
  getLocalStackConfig,
  getEnvConnection,
  getAppliedMigrations,
  diffMigrations,
  runPowerShell,
} from './lib/backup-restore-shared.mjs'

async function main() {
  const [mode, archivePath] = process.argv.slice(2)
  if (!['local', 'staging', 'prod'].includes(mode) || !archivePath) {
    console.error('Usage: node scripts/check-backup-freshness.mjs <local|staging|prod> <archive.zip>')
    process.exit(1)
  }

  // Extracting pulls out data.sql too (real emails and password hashes),
  // so the temp copy is removed even if reading the manifest fails.
  const tmp = mkdtempSync(join(tmpdir(), 'bslflash-freshness-'))
  let manifest
  try {
    runPowerShell(`Expand-Archive -Path '${archivePath}' -DestinationPath '${tmp}' -Force`)
    manifest = JSON.parse(readFileSync(join(tmp, 'manifest.json'), 'utf8'))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }

  // prod reads the read-only backup_reader URL (PROD_BACKUP_DB_URL), never an
  // admin one; staging reads STAGING_DB_URL, the one restores also use.
  const envPrefix = { staging: 'STAGING', prod: 'PROD_BACKUP' }[mode]
  const connection = mode === 'local' ? getLocalStackConfig() : getEnvConnection(envPrefix)

  const client = new Client({ connectionString: connection.dbUrl })
  await client.connect()
  let targetMigrations
  try {
    targetMigrations = await getAppliedMigrations(client)
  } finally {
    await client.end()
  }

  const drift = diffMigrations(manifest.prodMigrations, targetMigrations)
  if (drift.length === 0) {
    console.log(`Up to date as of ${manifest.createdAt}.`)
    return
  }

  console.warn(
    `Stale -- ${mode} has ${drift.length} migration(s) this backup (from ${manifest.createdAt}) doesn't know about:`,
  )
  for (const version of drift) console.warn(`  - ${version}`)
  process.exitCode = 1
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
