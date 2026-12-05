-- Read-only access for scripts/backup-prod.mjs and
-- scripts/check-backup-freshness.mjs, so the production backup env file
-- never needs a write-capable credential (the `postgres` connection string
-- or the service-role key).
--
-- Database: `backup_reader` reads every row of every table. It is given no
-- write privilege on any table.
--   - pg_read_all_data: SELECT on every table in every schema, including
--     auth and storage, which `postgres` can't grant per table (it holds no
--     grant option on auth's tables). This is broader than the backup
--     needs: it also reads schemas such as vault and cron, which can hold
--     secrets. Treat this credential as able to read everything.
--   - bypassrls: pg_read_all_data still applies RLS, and pg_dump refuses to
--     dump a table that RLS would filter. Only roles that themselves have
--     BYPASSRLS can grant it; `postgres` does.
--   - default_transaction_read_only: only a default, which the role can
--     turn off for its own session. What prevents writes is the missing
--     write grants, plus every SECURITY DEFINER function in public revoking
--     EXECUTE from PUBLIC (backup_reader is not in `authenticated`, so it
--     can't call them). A new SECURITY DEFINER function that skips that
--     revoke would be callable by this role.
-- Created NOLOGIN with no password, so this file is safe in a public repo
-- and harmless on local/staging. Enabling it is a manual, per-environment
-- step: `\password backup_reader` in psql (hashed client-side, so the
-- plaintext never reaches the server or the dashboard's query history),
-- then `alter role backup_reader login;`. See docs/deployment/backups.md.
--
-- `supabase db dump` can't be used with this role: the CLI always runs
-- pg_dump with `--role postgres`, which backup_reader can't switch to. The
-- backup script runs pg_dump directly instead.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'backup_reader') then
    create role backup_reader nologin bypassrls;
  end if;
end
$$;

grant pg_read_all_data to backup_reader;
alter role backup_reader set default_transaction_read_only = on;

-- Storage: there is no read-only Storage API key (secret/service-role keys
-- and S3 access keys all bypass RLS). Instead the backup signs in as a
-- dedicated auth user (created by scripts/create-backup-user.mjs) whose
-- app_metadata.backup_reader is true, and these policies let that user
-- SELECT every bucket and object. app_metadata is only writable with the
-- service-role key, so no user can grant it to themselves. Policies are
-- permissive and OR'ed with the existing ones, so this widens nothing for
-- anyone else.

create policy backup_reader_select_all_buckets
  on storage.buckets for select to authenticated
  using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'backup_reader', '') = 'true');

create policy backup_reader_select_all_objects
  on storage.objects for select to authenticated
  using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'backup_reader', '') = 'true');
