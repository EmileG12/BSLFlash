# backup_reader storage policies

**Created by migration:** [`20261205185618_add_backup_reader_role_and_storage_policies.sql`](../../supabase/migrations/20261205185618_add_backup_reader_role_and_storage_policies.sql)

**Purpose:** Let the backup auth user read every Storage bucket row and every object row, so [`backup-prod.mjs`](../deployment/backups.md) can download all Storage files. These policies are not scoped to a bucket, so they are documented here rather than under any one bucket.

The database role `backup_reader` is created by the same migration. Its purpose and grants are described in [backups.md](../deployment/backups.md#why-the-backup-reads-through-a-read-only-role).

## Behavior

Both policies are `FOR SELECT TO authenticated`, and match only when the caller's JWT has `app_metadata.backup_reader` equal to `'true'`. Policies are permissive, so they are OR'd with the existing policies on the same tables and widen nothing for any other user. `app_metadata` is writable only with the service-role key, so no user can set the flag on themselves.

| Policy | Table | Command | Applies to | Behavior |
|---|---|---|---|---|
| `backup_reader_select_all_buckets` | `storage.buckets` | SELECT | authenticated | Lets the backup user list every bucket, not only the public one. |
| `backup_reader_select_all_objects` | `storage.objects` | SELECT | authenticated | Lets the backup user read every object row in every bucket. |

The backup user is created by [`scripts/create-backup-user.mjs`](../../scripts/create-backup-user.mjs). Its one-time setup is in [backups.md](../deployment/backups.md#one-time-setup).

## Current definition

*From `pg_policies` on the local database (`supabase db dump` skips the `storage` schema):*

```sql
CREATE POLICY "backup_reader_select_all_buckets" ON "storage"."buckets" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((COALESCE(((( SELECT auth.jwt() AS jwt) -> 'app_metadata'::text) ->> 'backup_reader'::text), ''::text) = 'true'::text));

CREATE POLICY "backup_reader_select_all_objects" ON "storage"."objects" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((COALESCE(((( SELECT auth.jwt() AS jwt) -> 'app_metadata'::text) ->> 'backup_reader'::text), ''::text) = 'true'::text));
```
