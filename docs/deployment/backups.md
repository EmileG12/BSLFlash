# Production backups

Three scripts in `scripts/` back up production, check whether a backup is still current, and restore one onto the local stack or staging. A fourth, `scripts/create-backup-user.mjs`, is a one-time setup step for production (see [One-time setup](#one-time-setup)). Each is a plain Node file run with `node` directly. There are no `package.json` aliases for them. All of them shell out to PowerShell for zip handling, so they only run on Windows as written. The backup also needs Docker running, because it runs `pg_dump` in a container.

None of them run from CI. See [Why nothing runs in CI](#why-nothing-runs-in-ci).

## Environment variables

The scripts read these from `process.env`. The primary way to provide them is a per-environment env file at the repo root, loaded with Node's `--env-file` flag:

- `.env.backup.prod` holds the `PROD_*` variables.
- `.env.backup.staging` holds the `STAGING_*` variables.
- `.env.backup.admin` holds `PROD_SERVICE_ROLE_KEY`, and is used only for the one-time `create-backup-user.mjs prod` run. Delete it straight after that run.

Each file is one `KEY=value` per line. `.gitignore` ignores `.env.backup*`. Setting the same variables with `$env:` in your PowerShell session is the alternative; they last only until the session closes.

The names are chosen so that Vite never loads them. Vite auto-loads `.env`, `.env.local`, `.env.[mode]`, and `.env.[mode].local`, so a name outside that set cannot leak into a frontend build. Each file covers one environment, so a command can load only one target's credentials. The backup never has the service-role key in its process, and a staging restore never has prod keys in it. `--env-file` is used rather than a script that sets variables, because a child process cannot modify its parent PowerShell's environment.

`.claude/settings.json` denies Claude Code's file tools `Read` and `Edit` on `**/.env` and `**/.env.*`, which covers these files. Permission rules don't bind shell commands, so the `.claude/hooks/block-env-file-access.mjs` hook denies any Bash or PowerShell command that names a `.env` file, including `node --env-file=...` (see [workflow-automation.md](../workflow-automation.md)). So the user runs every command that loads these files. Both are guards on the assistant only: the files stay plaintext on disk.

| Variable | Used by | Purpose |
|---|---|---|
| `PROD_BACKUP_DB_URL` | `backup-prod.mjs`, `check-backup-freshness.mjs prod` | Connection string for the read-only `backup_reader` role (pooler, session mode, username `backup_reader.<project-ref>`). |
| `PROD_SUPABASE_URL` | `backup-prod.mjs`, `create-backup-user.mjs prod` | Production project API URL. |
| `PROD_PUBLISHABLE_KEY` | `backup-prod.mjs` | Production publishable key, used to sign in as the backup auth user. |
| `PROD_BACKUP_EMAIL` | `backup-prod.mjs`, `create-backup-user.mjs prod` | Login of the backup auth user. |
| `PROD_BACKUP_PASSWORD` | `backup-prod.mjs`, `create-backup-user.mjs prod` | Password of the backup auth user. |
| `PROD_SERVICE_ROLE_KEY` | `create-backup-user.mjs prod` | Production service role key. Lives in `.env.backup.admin`, not `.env.backup.prod`. |
| `STAGING_DB_URL` | `restore-backup.mjs staging`, `check-backup-freshness.mjs staging` | Staging Postgres connection string. |
| `STAGING_SUPABASE_URL` | `restore-backup.mjs staging` | Staging project API URL. |
| `STAGING_SERVICE_ROLE_KEY` | `restore-backup.mjs staging` | Staging service role key. |

`local` needs none of these. The scripts read its connection info from `npx supabase status -o json`, so the local stack must be running (`npx supabase start`). `create-backup-user.mjs local` reads `LOCAL_BACKUP_EMAIL` and `LOCAL_BACKUP_PASSWORD` instead.

## One-time setup

Production needs three steps before the first backup. Run them in this order.

1. **Apply the migration** [`20261205185618_add_backup_reader_role_and_storage_policies.sql`](../../supabase/migrations/20261205185618_add_backup_reader_role_and_storage_policies.sql). Like any other migration, it reaches production when it is merged to `main` and the [`deploy-migrations.yml`](./ci-cd.md) workflow runs. It creates the `backup_reader` role and the two Storage policies in [backup-reader-policies.md](../storage/backup-reader-policies.md). The role is created `NOLOGIN` with no password, so applying it enables nothing yet.

2. **Enable login and set the password** in psql, connected to the production database as `postgres`:

   ```
   \password backup_reader
   alter role backup_reader login;
   ```

   `\password` prompts for the password and hashes it client-side, so the plaintext never reaches the server or the dashboard's SQL history. Put that password into the password part of `PROD_BACKUP_DB_URL`. The connection string's username is `backup_reader.<project-ref>`, the username format the Supabase pooler uses.

3. **Create the backup auth user.** Put `PROD_SUPABASE_URL`, `PROD_BACKUP_EMAIL`, and `PROD_BACKUP_PASSWORD` in `.env.backup.prod`, and `PROD_SERVICE_ROLE_KEY` in `.env.backup.admin`. Then run:

   ```
   node --env-file=.env.backup.prod --env-file=.env.backup.admin scripts/create-backup-user.mjs prod
   ```

   Delete `.env.backup.admin` immediately after. The backup itself never needs the service-role key.

Staging needs no run of its own: a prod restore copies the backup user there (see [Why the backup user exists](#why-the-backup-user-exists)).

For the local stack, `node --env-file=<your file> scripts/create-backup-user.mjs local` creates the same user using `LOCAL_BACKUP_EMAIL` and `LOCAL_BACKUP_PASSWORD`, with connection info from `supabase status`.

`scripts/create-backup-user.mjs` creates the user with `email_confirm: true`, `user_metadata: { username: 'backup-reader' }`, and `app_metadata: { backup_reader: true }`. It calls the Auth Admin API with the service-role key. The dashboard's "Add user" cannot be used, because the `handle_new_user` trigger rejects any new user without a `username` in `user_metadata`.

## Backup: `scripts/backup-prod.mjs`

```
node --env-file=.env.backup.prod scripts/backup-prod.mjs
```

Or, with `PROD_*` set in the shell instead, `node scripts/backup-prod.mjs`. Docker must be running.

Takes no arguments. Writes `backup/backup-<timestamp>.zip` relative to the current directory, where `<timestamp>` is the ISO time with `:` and `.` replaced by `-`. Both `backup/` and `*.zip` are gitignored.

Steps, in order:

1. Reads every row of `supabase_migrations.schema_migrations` (version, name, statements) over `PROD_BACKUP_DB_URL`. This is the first database read, and the result is kept for step 6 and for `migrations.json`.
2. Dumps the `public` schema as DDL to `schema.sql` with `pg_dump --schema-only --quote-all-identifiers -n public`.
3. Dumps the auth/storage triggers and policies to `cross-schema.sql` (see below).
4. Dumps data only for `public`, `auth`, and `storage` to `data.sql` with `pg_dump --data-only --column-inserts --no-large-objects`, excluding `auth.schema_migrations`, `storage.migrations`, and `supabase_functions.migrations`.
5. Signs in as the backup auth user (`PROD_BACKUP_EMAIL`) with `PROD_PUBLISHABLE_KEY`, lists every Storage bucket, and downloads every object, recording each object's MIME type. The type is the list entry's `metadata.mimetype`, falling back to the downloaded blob's type. If neither is present, the run fails. The session is signed out at the end.
6. Re-reads the applied migration versions and aborts if they differ from step 1.
7. Writes `migrations.json` and `manifest.json`, including the `public` schema's owner and grants and `supabase_admin`'s default privileges in `public` (both read from the database during the dump steps), then zips the temp directory with `Compress-Archive`.

The two `pg_dump` runs (steps 2 and 4) happen inside a `postgres:17` Docker container (`docker run --rm`), and the connection string reaches the container as an environment variable, not as an argument, so it does not appear in a process list. The image's major version must be at least production's, which is `major_version` in `supabase/config.toml`.

Both `pg_dump` outputs are passed through `normalizeDump` in [`scripts/lib/backup-restore-shared.mjs`](../../scripts/lib/backup-restore-shared.mjs). It drops the `\restrict` and `\unrestrict` lines (psql meta-commands emitted by pg_dump 17.6 and later), the `CREATE SCHEMA public;` line, and every `ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin"` line. The restore runs these files through node-postgres, which cannot execute meta-commands, and it keeps the target's existing `public` schema, so a `CREATE SCHEMA` for it would fail. The `supabase_admin` lines are dropped because only members of `supabase_admin`, Supabase's internal superuser, can run them, and `postgres` is not one on a hosted project, so left in they would roll back a staging restore. The target's own `supabase_admin` defaults are kept instead, and the restore compares them with the archive's record (step 3 of the restore below). The `postgres` role's default privileges in `public` come from the `ALTER DEFAULT PRIVILEGES FOR ROLE "postgres"` lines in `schema.sql`.

Archive layout:

```
schema.sql             public schema DDL
cross-schema.sql       triggers and RLS policies on auth/storage tables
data.sql               data for public, auth, storage
migrations.json        prod's schema_migrations rows: version, name, statements
manifest.json          createdAt, prodMigrations (versions), buckets (names), contentTypes (per bucket, per path), publicSchema (owner, grants), supabaseAdminDefaultPrivileges (supabase_admin's default privileges in public, as sorted objtype:acl strings)
storage/<bucket>/...   every object's bytes, at its object path
```

`cross-schema.sql` contains:

- Every non-internal trigger on an `auth` or `storage` table whose function lives in `public` (for example `on_auth_user_created` on `auth.users`). Each is emitted as `drop trigger if exists` followed by the trigger definition.
- Every RLS policy on a table in `auth` or `storage` (for example the sign-videos policies, which call `public.is_admin()`). These are emitted as plain `create policy` statements. The restore clears the target's own policies on those schemas first, so the archive's set becomes the exact set.

The statements are generated with an empty `search_path`, so every name is schema-qualified and the file does not depend on the session that restores it.

Storage listing paginates in 1000-entry pages (shared with the restore's file-deletion step, see below), so folders with more entries than that are still fully downloaded.

Edge cases:

- A failure aborts the run and writes no archive. The temp directory is removed in both cases, since it holds `data.sql` with real emails and password hashes.
- If Docker cannot be started at all, the run aborts with `Could not start Docker (is it running?)`. A `pg_dump` container that exits non-zero aborts the run with `pg_dump exited with code <n>`.
- The migration re-check in step 6 compares versions only. A migration applied mid-backup fails the run with "Production migrations changed while the backup was running -- run it again."

### Why `cross-schema.sql` exists

The restore drops each object in `public` with `cascade`, which also removes objects outside `public` that depend on it. The `on_auth_user_created` trigger on `auth.users` is attached to a table outside `public` and depends on `public.handle_new_user`, so dropping that function removes the trigger. The sign-videos storage policies, which call `public.is_admin()`, are dropped before that step by `dropManagedSchemaPolicies`. A `-s public` schema dump includes neither, so both are captured separately in `cross-schema.sql` and recreated during the restore.

### Why the backup reads through a read-only role

The backup connects as `backup_reader`, not `postgres`. A leaked env file should expose data but never allow dropping schemas or changing production, and `postgres` can do both.

The role holds `pg_read_all_data`, which gives `SELECT` on every table in every schema, including `auth` and `storage`. `postgres` cannot grant per-table reads on `auth`'s tables, because it holds no grant option there. The role also has `bypassrls`. `pg_read_all_data` still applies RLS, and `pg_dump` refuses to dump a table that RLS would filter. Only roles that themselves have `BYPASSRLS` can grant it, and `postgres` does. `pg_read_all_data` is broader than the backup needs: it also reads schemas such as `vault` and `cron`, which can hold secrets, so treat this credential as able to read everything. The role is `default_transaction_read_only`, but that is only a default the role can switch off for its own session. Writes are prevented by the missing write grants, and by every `SECURITY DEFINER` function in `public` revoking `EXECUTE` from `PUBLIC` (`backup_reader` is not in `authenticated`). A new `SECURITY DEFINER` function that skips that revoke would be callable by this role. The full role definition is in the migration named in [One-time setup](#one-time-setup).

### Why pg_dump runs directly, not through `supabase db dump`

The Supabase CLI always runs `pg_dump` with `--role postgres`, which `backup_reader` cannot switch to. The backup runs `pg_dump` itself, in Docker.

### Why Docker

Docker is already required for the local stack, and the container pins the `pg_dump` version. The major version has to match or exceed production's, so the image tag is set in one place in the script (`PG_DUMP_IMAGE`).

### Why the backup user exists

There is no read-only Storage key. The secret key, the service-role key, and the S3 access keys all bypass RLS. Instead the backup signs in as a dedicated auth user whose `app_metadata.backup_reader` flag is `true`, and two Storage policies let that user read every bucket and object row (see [backup-reader-policies.md](../storage/backup-reader-policies.md)). `app_metadata` is writable only with the service-role key, so no user can grant the flag to themselves.

The backup user is an ordinary authenticated user. It can do whatever any signup can. A prod restore copies it to staging, which is accepted because staging holds a copy of production's data anyway.

## Freshness check: `scripts/check-backup-freshness.mjs`

```
node scripts/check-backup-freshness.mjs local backup/<file>.zip
node --env-file=.env.backup.staging scripts/check-backup-freshness.mjs staging backup/<file>.zip
node --env-file=.env.backup.prod scripts/check-backup-freshness.mjs prod backup/<file>.zip
```

`staging` and `prod` also accept the variables from the shell instead of the env file. `prod` reads `PROD_BACKUP_DB_URL`, the same read-only `backup_reader` URL the backup uses, and not an admin connection.

Read-only, and needs no service role key. It extracts the archive to a temp directory, reads `manifest.json` from it, then compares the archive's `prodMigrations` with the target's `supabase_migrations.schema_migrations`. The temp directory is removed whether or not the read succeeds, since extraction also writes `data.sql` there.

- No drift: prints `Up to date as of <createdAt>.` and exits 0.
- Drift: prints a `Stale` line, then each migration the target has that the archive does not, and exits 1.

Only migrations the target has and the archive lacks count as drift. A target that is behind the archive is not flagged.

## Restore: `scripts/restore-backup.mjs`

```
node scripts/restore-backup.mjs local backup/<file>.zip
node --env-file=.env.backup.staging scripts/restore-backup.mjs staging backup/<file>.zip
```

`staging` also accepts the variables from the shell instead of the env file.

A full overwrite, not a merge. Both targets run the same sequence. Only the connection source and the confirmation word differ.

Steps, in order:

1. Extracts the archive to a temp directory and reads `manifest.json`, `schema.sql`, `cross-schema.sql`, `data.sql`, and `migrations.json`, then checks that every archived file has a recorded content type in `manifest.json`, and that the manifest records the `public` schema's owner and grants and `supabase_admin`'s default privileges in `public`. An archive missing any of these fails here, before anything on the target is touched. An archive made before these were recorded is rejected with a message asking for a new backup.
2. Connects to the target database, then checks that `data.sql` has no rows for an `auth` or `storage` table the connecting role may not `TRUNCATE`. Supabase keeps some internal tables, such as `storage.buckets_vectors` and `storage.vector_indexes`, off-limits to `postgres`. If the archive has data for one, the restore stops here with nothing changed, because it could not reproduce that data.
3. Compares the target's `supabase_admin` default privileges in `public` with the archive's. If they differ, it prints both lists as a warning and carries on. Nothing on the target is changed.
4. Checks migration drift against the target. If the target has migrations the archive lacks, it prints them and requires typing `ROLLBACK`. Any other input aborts before anything changes.
5. Requires typing the mode name (`local` or `staging`). Any other input aborts before anything changes.
6. Deletes storage files that are not in the archive. It lists every bucket on the target, not only the buckets in the archive, and removes each object whose path is not present under `storage/<bucket>/` in the archive, in batches of 100. A bucket that the archive does not contain is emptied of files. The buckets themselves are not removed by this step.
7. Runs one database transaction:
   - Drops every RLS policy on `auth` and `storage` tables.
   - Empties `public` but keeps the schema. Drops every view, materialized view, table, foreign table, standalone sequence, function, procedure, aggregate, and composite, domain, enum, or range type in it, each with `drop ... if exists ... cascade`. Objects owned by an extension are skipped. Partitions, sequences owned by a column, multirange types, and table row types are not listed separately, since they go with their parent. Throws if anything is left.
   - Sets `public`'s owner and grants to prod's recorded ones. Revokes every schema grant prod does not have, grants the ones it does, then re-reads and throws on any mismatch. The restore adds no grants of its own. Grants on the objects inside `public` come from `schema.sql`. The grants are recorded separately because `pg_dump` only emits schema grants that differ from Postgres' built-in defaults for `public`, so a default grant prod still has (for example `USAGE` to `PUBLIC`) would otherwise be missing.
   - Revokes all of the restoring role's own default privileges in `public`, so the restore leaves none that prod's backup lacks. The `ALTER DEFAULT PRIVILEGES FOR ROLE "postgres"` lines in `schema.sql` then restore prod's. `supabase_admin`'s defaults are not touched.
   - Runs `schema.sql`.
   - Runs `cross-schema.sql`.
   - Truncates every base table in `auth` and `storage` with `cascade`, except the two internal tracking tables `auth.schema_migrations` and `storage.migrations`, and except tables the role may not `TRUNCATE` (left as they are; step 2 has already checked the archive has no data for them). The tracking tables are truncated only if `data.sql` reloads them. The schemas and their DDL are not dropped.
   - Sets `session_replication_role = replica`, runs `data.sql`, then resets it.
   - Replaces the contents of `supabase_migrations.schema_migrations` with the rows from `migrations.json`.
   - Commits. Any error rolls back and rethrows.
8. For each bucket in the manifest, uploads every file under `storage/<bucket>/` with the service-role client (`upsert: true`), passing the MIME type recorded in `manifest.json` as `contentTypes[bucket][path]`. Without an explicit type the client sends `text/plain;charset=UTF-8`, which `sign-videos`' `allowed_mime_types` (`video/mp4`, `video/webm`) rejects.

Edge cases:

- A failure during step 6 throws before the database step. The database is untouched, but some target files may already have been deleted.
- A failure during step 7 rolls the database back, but step 6 has already deleted the target's files that are not in the archive. The error says `<mode>` is inconsistent until the restore is re-run.
- A failure during step 8 leaves the database on production's state with only some files uploaded. The error says to re-run the restore before using `<mode>`.
- Local restore does not use `supabase db reset` or `supabase/seed.sql`. Those belong to the separate `npm run db:reset:seeded` workflow.

### Why auth and storage are truncated, not dropped

The script's header records the reason: on a hosted Supabase project the `postgres` role does not own the `auth` and `storage` schemas, and recreating them could break the GoTrue and Storage containers. Only the objects inside `public` are dropped and rebuilt, and the `public` schema itself is kept (see the next section).

### Why public is emptied, not dropped

`drop schema public` would also delete the schema's rows in `pg_default_acl`, which hold `supabase_admin`'s default privileges in `public`. `postgres` cannot recreate those, because only `supabase_admin` members can run `ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin`, and `postgres` is not one on a hosted project. Keeping the schema keeps them, so the target stays as Supabase set it up.

### Why supabase_admin's defaults are compared, not restored

The restore cannot change them either way, since only `supabase_admin` members can, so it keeps the target's own. Supabase sets them identically on every project, so a difference is reported as a warning rather than an abort, and it does not break the restored data.

### Why the internal tracking tables are left alone

GoTrue and Storage record their own schema version in `auth.schema_migrations` and `storage.migrations`. Emptying those without reloading them makes the containers try to re-run their migrations against tables that already exist, on next start. So they are skipped by the truncate, unless `data.sql` contains rows for them, in which case they are emptied first to avoid duplicate-key errors on the reload.

### Why files are deleted before the database step

The Storage API finds files through their `storage.objects` rows. Once those rows are replaced with production's, the target's own files can no longer be seen through the API and so can never be deleted. Deletion therefore runs first.

### Why the migration history is replaced

The restore replaces the target's migration history with prod's (step 7). The script's header notes that because the history is replaced, the next `supabase db push` re-applies the migrations the restore discarded.

### Why local gets the same migration guard as staging

A production restore replaces local's schema and migration state with production's as of backup time. That is why the `ROLLBACK` guard applies to `local` as well as `staging`.

## Why nothing runs in CI

Running the backup in CI would need production credentials as CI secrets: the `backup_reader` database URL and the backup user's password. A backup reads every user's email and password hash and every private file. This repository is public, so its workflow logs and uploaded artifacts are readable by anyone: any PII a backup job printed or uploaded would be exposed.

So the `deploy-production` job in [`deploy-migrations.yml`](./ci-cd.md) only writes a reminder to the job summary. The freshness check is separate and read-only, so it can be recommended after every production deploy without needing the service role key.
