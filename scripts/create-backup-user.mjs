// One-time setup: creates the auth user that scripts/backup-prod.mjs signs
// in as to read Storage. Its app_metadata.backup_reader flag matches the
// SELECT policies on storage.buckets / storage.objects added by
// supabase/migrations/*_add_backup_reader_role_and_storage_policies.sql.
// app_metadata can only be set with the service-role key, which is why
// this needs it once, and why no user can give themselves the flag.
//
// The dashboard's "Add user" can't be used: the handle_new_user trigger
// rejects any new user without a `username` in user_metadata.
//
// Staging needs no run of its own: a prod restore copies this user there.
//
// Usage:
//   prod  -- the service-role key goes in a separate, temporary
//            .env.backup.admin (gitignored), deleted after this one run:
//              PROD_SERVICE_ROLE_KEY=...
//            node --env-file=.env.backup.prod --env-file=.env.backup.admin scripts/create-backup-user.mjs prod
//            Reads PROD_SUPABASE_URL, PROD_SERVICE_ROLE_KEY,
//            PROD_BACKUP_EMAIL, PROD_BACKUP_PASSWORD.
//   local -- connection info comes from `supabase status`; the login from
//            LOCAL_BACKUP_EMAIL, LOCAL_BACKUP_PASSWORD.
//            node --env-file=<your file> scripts/create-backup-user.mjs local

import { createClient } from '@supabase/supabase-js'
import { getLocalStackConfig } from './lib/backup-restore-shared.mjs'

const USERNAME = 'backup-reader'

function requireEnv(name) {
  const value = process.env[name]
  if (!value) throw new Error(`Missing ${name} environment variable.`)
  return value
}

async function main() {
  const [mode] = process.argv.slice(2)
  if (!['local', 'prod'].includes(mode)) {
    console.error('Usage: node scripts/create-backup-user.mjs <local|prod>')
    process.exit(1)
  }

  const prefix = mode.toUpperCase()
  const { supabaseUrl, serviceRoleKey } =
    mode === 'local'
      ? getLocalStackConfig()
      : { supabaseUrl: requireEnv('PROD_SUPABASE_URL'), serviceRoleKey: requireEnv('PROD_SERVICE_ROLE_KEY') }
  const email = requireEnv(`${prefix}_BACKUP_EMAIL`)
  const password = requireEnv(`${prefix}_BACKUP_PASSWORD`)

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { username: USERNAME },
    app_metadata: { backup_reader: true },
  })
  if (error) throw new Error(`Failed to create backup user: ${error.message}`)

  console.log(`Created backup user ${data.user.id} on ${mode}.`)
  if (mode === 'prod') {
    console.log('Delete .env.backup.admin now -- the backup itself never needs the service-role key.')
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
