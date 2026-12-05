// Shared helpers for scripts/backup-prod.mjs, scripts/restore-backup.mjs,
// and scripts/check-backup-freshness.mjs.

import { execSync } from 'node:child_process'
import readline from 'node:readline/promises'
import { stdin, stdout } from 'node:process'

// Schemas owned by Supabase's own containers (GoTrue, Storage). Their DDL is
// never dropped or recreated by a restore -- only their data is reloaded.
const MANAGED_SCHEMAS = ['auth', 'storage']

// GoTrue's and Storage's own internal migration bookkeeping. Truncating
// these without reloading them makes the containers try to re-run their
// migrations against tables that already exist on next start.
const INTERNAL_TRACKING_TABLES = ['"auth"."schema_migrations"', '"storage"."migrations"']

function quoteIdent(name) {
  return `"${name.replace(/"/g, '""')}"`
}

export function getLocalStackConfig() {
  // execSync (not execFileSync) so this resolves npx.cmd correctly on
  // Windows; the command is a fixed literal, not user input.
  const raw = execSync('npx supabase status -o json', { encoding: 'utf8' })
  const status = JSON.parse(raw)
  return {
    dbUrl: status.DB_URL,
    supabaseUrl: status.API_URL,
    serviceRoleKey: status.SERVICE_ROLE_KEY,
  }
}

export function getEnvConnection(prefix) {
  const dbUrl = process.env[`${prefix}_DB_URL`]
  if (!dbUrl) {
    throw new Error(`Missing ${prefix}_DB_URL environment variable.`)
  }
  return {
    dbUrl,
    supabaseUrl: process.env[`${prefix}_SUPABASE_URL`],
    serviceRoleKey: process.env[`${prefix}_SERVICE_ROLE_KEY`],
  }
}

export async function getAppliedMigrations(client) {
  const { rows } = await client.query(
    'select version from supabase_migrations.schema_migrations order by version',
  )
  return rows.map((row) => row.version)
}

export async function getMigrationHistory(client) {
  const { rows } = await client.query(
    'select version, name, statements from supabase_migrations.schema_migrations order by version',
  )
  return rows
}

export async function replaceMigrationHistory(client, rows) {
  await client.query('delete from supabase_migrations.schema_migrations')
  for (const row of rows) {
    await client.query(
      'insert into supabase_migrations.schema_migrations (version, name, statements) values ($1, $2, $3)',
      [row.version, row.name, row.statements],
    )
  }
}

export function diffMigrations(knownMigrations, targetMigrations) {
  const known = new Set(knownMigrations)
  return targetMigrations.filter((version) => !known.has(version))
}

async function listTablesInSchemas(client, schemas) {
  const { rows } = await client.query(
    `select table_schema, table_name from information_schema.tables
     where table_schema = any($1) and table_type = 'BASE TABLE'`,
    [schemas],
  )
  return rows.map((row) => `${quoteIdent(row.table_schema)}.${quoteIdent(row.table_name)}`)
}

function tablesInDump(sql) {
  const found = new Set()
  const pattern = /^(?:INSERT INTO|COPY)\s+"?([\w$]+)"?\."?([\w$]+)"?/gim
  for (const match of sql.matchAll(pattern)) {
    found.add(`${quoteIdent(match[1])}.${quoteIdent(match[2])}`)
  }
  return found
}

// Every managed-schema table to wipe before loading data.sql: all of them,
// except the containers' internal tracking tables -- unless the dump itself
// reloads those, in which case they must be emptied first to avoid
// duplicate-key errors.
export async function managedTablesToTruncate(client, dataSql) {
  const dumped = tablesInDump(dataSql)
  const blocked = new Set(await untruncatableManagedTables(client))
  const tables = await listTablesInSchemas(client, MANAGED_SCHEMAS)
  return tables.filter(
    (table) => !blocked.has(table) && (!INTERNAL_TRACKING_TABLES.includes(table) || dumped.has(table)),
  )
}

// Managed-schema tables the restoring role may not TRUNCATE. Supabase keeps
// some internal tables (e.g. storage.buckets_vectors, storage.vector_indexes)
// off-limits to `postgres`: no TRUNCATE, DELETE or INSERT. The restore
// leaves them alone, which is only safe when the archive has no data for
// them -- checked up front by tablesBlockedForRestore.
async function untruncatableManagedTables(client) {
  const { rows } = await client.query(
    `select table_schema, table_name
     from information_schema.tables
     where table_schema = any($1) and table_type = 'BASE TABLE'
       and not has_table_privilege(current_user, format('%I.%I', table_schema, table_name), 'TRUNCATE')`,
    [MANAGED_SCHEMAS],
  )
  // Quoted the same way as listTablesInSchemas and tablesInDump, so the
  // names compare equal.
  return rows.map((row) => `${quoteIdent(row.table_schema)}.${quoteIdent(row.table_name)}`)
}

// Tables the archive has data for that the restoring role can't clear and
// reload. Non-empty means the restore can't reproduce the archive, so it
// must stop before changing anything. The internal tracking tables are
// excluded from the dump, so they never appear here.
export async function tablesBlockedForRestore(client, dataSql) {
  const dumped = tablesInDump(dataSql)
  return (await untruncatableManagedTables(client)).filter((table) => dumped.has(table))
}

// Objects in the managed schemas that emptying public (each drop uses
// `cascade`) takes with it, or that a full mirror must reset: triggers on auth/storage
// tables whose function lives in public (e.g. on_auth_user_created), and
// every RLS policy on auth/storage tables (e.g. sign-videos' policies,
// which call public.is_admin()). A `-s public` schema dump includes
// neither, since they're attached to tables outside public.
export async function dumpManagedSchemaDependents(client) {
  // An empty search_path makes pg_get_triggerdef and the policy
  // expressions fully schema-qualify every name, so the output doesn't
  // depend on the restoring session's search_path.
  await client.query("set search_path = ''")

  const statements = []

  const { rows: triggers } = await client.query(
    `select n.nspname as schema_name, c.relname as table_name, t.tgname as trigger_name,
            pg_get_triggerdef(t.oid) as definition
     from pg_trigger t
     join pg_class c on c.oid = t.tgrelid
     join pg_namespace n on n.oid = c.relnamespace
     join pg_proc p on p.oid = t.tgfoid
     join pg_namespace pn on pn.oid = p.pronamespace
     where not t.tgisinternal and n.nspname = any($1) and pn.nspname = 'public'
     order by 1, 2, 3`,
    [MANAGED_SCHEMAS],
  )
  for (const trigger of triggers) {
    const table = `${quoteIdent(trigger.schema_name)}.${quoteIdent(trigger.table_name)}`
    statements.push(`drop trigger if exists ${quoteIdent(trigger.trigger_name)} on ${table};`)
    statements.push(`${trigger.definition};`)
  }

  const { rows: policies } = await client.query(
    `select schemaname, tablename, policyname, permissive, roles::text[] as roles, cmd, qual, with_check
     from pg_policies
     where schemaname = any($1)
     order by 1, 2, 3`,
    [MANAGED_SCHEMAS],
  )
  for (const policy of policies) {
    const roles = policy.roles.map((role) => (role === 'public' ? 'public' : quoteIdent(role))).join(', ')
    let sql =
      `create policy ${quoteIdent(policy.policyname)} on ` +
      `${quoteIdent(policy.schemaname)}.${quoteIdent(policy.tablename)} ` +
      `as ${policy.permissive} for ${policy.cmd} to ${roles}`
    if (policy.qual) sql += ` using (${policy.qual})`
    if (policy.with_check) sql += ` with check (${policy.with_check})`
    statements.push(`${sql};`)
  }

  await client.query('reset search_path')
  return `${statements.join('\n')}\n`
}

// Clears the target's own managed-schema policies so the archive's set
// (from dumpManagedSchemaDependents) becomes the exact set afterward.
export async function dropManagedSchemaPolicies(client) {
  const { rows } = await client.query(
    'select schemaname, tablename, policyname from pg_policies where schemaname = any($1)',
    [MANAGED_SCHEMAS],
  )
  for (const policy of rows) {
    await client.query(
      `drop policy if exists ${quoteIdent(policy.policyname)} on ` +
        `${quoteIdent(policy.schemaname)}.${quoteIdent(policy.tablename)}`,
    )
  }
}

// One line reader shared by every prompt. A new readline interface per
// prompt loses input: the first one buffers every line already waiting on
// stdin (e.g. answers piped in), and the next prompt then waits forever.
let promptLines
let promptInterface

// Call once all prompts are done, so the open stdin reader doesn't keep the
// process alive.
export function closePrompts() {
  promptInterface?.close()
  promptInterface = undefined
  promptLines = undefined
}

export async function promptTyped(warning, expected) {
  console.warn(warning)
  if (!promptLines) {
    promptInterface = readline.createInterface({ input: stdin })
    promptLines = promptInterface[Symbol.asyncIterator]()
  }
  stdout.write(`Type "${expected}" to continue, anything else aborts: `)
  const { value, done } = await promptLines.next()
  const answer = done ? '' : value
  if (answer.trim() !== expected) {
    throw new Error(`Confirmation did not match "${expected}" -- aborting, nothing was changed.`)
  }
}

export function runPowerShell(command) {
  execSync(`powershell -NoProfile -Command "${command}"`, { stdio: 'inherit' })
}

// Recursively lists every object in a bucket as { path, mimetype },
// paginating so folders with 1000+ entries aren't silently truncated.
export async function listAllObjects(supabase, bucket, prefix = '') {
  const objects = []
  const limit = 1000
  let offset = 0
  while (true) {
    const { data: entries, error } = await supabase.storage.from(bucket).list(prefix, { limit, offset })
    if (error) throw new Error(`Failed to list ${bucket}/${prefix}: ${error.message}`)

    for (const entry of entries) {
      const entryPath = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.id === null) {
        objects.push(...(await listAllObjects(supabase, bucket, entryPath)))
      } else {
        objects.push({ path: entryPath, mimetype: entry.metadata?.mimetype })
      }
    }

    if (entries.length < limit) break
    offset += limit
  }
  return objects
}

// Brings raw pg_dump output in line with what restore-backup.mjs runs
// through node-postgres:
//   - \restrict / \unrestrict are psql meta-commands (pg_dump 17.6+), not
//     SQL, and fail outside psql.
//   - The restore keeps the target's public schema (it only empties it),
//     so a CREATE SCHEMA for it would fail.
//   - `ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin"` can only be run
//     by a member of supabase_admin, Supabase's internal superuser, which
//     `postgres` isn't on a hosted project. Left in, it fails a staging
//     restore and rolls the whole thing back. Dropping them only affects
//     objects supabase_admin creates in public later (e.g. through the
//     dashboard); the migrations grant table access explicitly.
// Splits on \n only and rejoins with \n, so every kept line keeps its exact
// bytes -- a \r\n inside a multi-line string value in data.sql survives
// unchanged. The patterns match only the exact lines pg_dump emits
// (`\restrict <random key>`), not data that merely starts the same way.
export function normalizeDump(sql) {
  return sql
    .split('\n')
    .filter((line) => !/^\\(un)?restrict [A-Za-z0-9]+\r?$/.test(line))
    .filter((line) => !/^CREATE SCHEMA "?public"?;\r?$/.test(line))
    .filter((line) => !/^ALTER DEFAULT PRIVILEGES FOR ROLE "?supabase_admin"? /.test(line))
    .join('\n')
}

// The public schema's owner and grants, exactly as the source has them.
// The restore keeps the target's `public` schema and resets its owner and
// grants to these. pg_dump can't supply them: it only emits grants that differ from
// Postgres' built-in defaults for `public`, so a default grant prod still
// has (e.g. USAGE to PUBLIC) would be missing. Recording the full list
// lets the restore reproduce prod's schema privileges, adding none of its
// own.
export async function getPublicSchemaPrivileges(client) {
  const { rows } = await client.query(
    `select pg_get_userbyid(n.nspowner) as owner,
            coalesce(json_agg(json_build_object(
              'grantee', case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
              'privilege', a.privilege_type,
              'grantable', a.is_grantable
            )) filter (where a.grantee is not null), '[]') as grants
     from pg_namespace n
     left join lateral aclexplode(n.nspacl) a on true
     where n.nspname = 'public'
     group by n.nspowner`,
  )
  if (rows.length !== 1) throw new Error('Could not read the public schema.')
  return { owner: rows[0].owner, grants: rows[0].grants }
}

// Drops every object inside `public` but keeps the schema itself. Dropping
// the schema would also delete its rows in pg_default_acl, including
// supabase_admin's default privileges, which `postgres` isn't allowed to
// recreate. Keeping the schema keeps them. Objects that belong to an
// extension are left alone. `cascade` also drops dependents outside
// public (e.g. auth/storage triggers and policies calling public
// functions); cross-schema.sql recreates those.
export async function emptyPublicSchema(client) {
  const { rows } = await client.query(PUBLIC_SCHEMA_OBJECTS_SQL)
  for (const { kind, ident } of rows) {
    await client.query(`drop ${kind} if exists ${ident} cascade`)
  }
  const { rows: left } = await client.query(PUBLIC_SCHEMA_OBJECTS_SQL)
  if (left.length > 0) {
    throw new Error(`Could not empty the public schema; still present: ${left.map((row) => row.ident).join(', ')}`)
  }
}

// Every droppable object in public that no extension owns, in drop order.
// Sequences owned by a table column, multirange types (dropped with their
// range type) and table row types (dropped with their table) aren't listed
// separately.
const PUBLIC_SCHEMA_OBJECTS_SQL = `
  select kind, ident from (
    select case c.relkind when 'v' then 'view' when 'm' then 'materialized view'
                          when 'f' then 'foreign table' when 'S' then 'sequence' else 'table' end as kind,
           format('%I.%I', n.nspname, c.relname) as ident,
           case when c.relkind in ('v', 'm') then 1 when c.relkind = 'S' then 3 else 2 end as ord
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S') and not c.relispartition
      and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
      and not (c.relkind = 'S' and exists (
        select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid
          and d.refclassid = 'pg_class'::regclass and d.deptype in ('a', 'i')))
    union all
    select case p.prokind when 'p' then 'procedure' when 'a' then 'aggregate' else 'function' end,
           format('%I.%I(%s)', n.nspname, p.proname, case when p.prokind = 'a' and pg_get_function_identity_arguments(p.oid) = '' then '*' else pg_get_function_identity_arguments(p.oid) end), 4
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
    union all
    select case t.typtype when 'd' then 'domain' else 'type' end, format('%I.%I', n.nspname, t.typname), 5
    from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typtype in ('c', 'd', 'e', 'r')
      and (t.typtype <> 'c' or (select c.relkind from pg_class c where c.oid = t.typrelid) = 'c')
      and not exists (select 1 from pg_depend d where d.classid = 'pg_type'::regclass and d.objid = t.oid and d.deptype = 'e')
  ) objects
  order by ord, ident`

function grantKey({ grantee, privilege, grantable }) {
  return `${grantee}|${privilege}|${grantable}`
}

function roleSql(name) {
  return name === 'PUBLIC' ? 'public' : quoteIdent(name)
}

// Makes the kept public schema's owner and grants exactly the recorded
// (prod's) ones: revokes every grant prod doesn't have, adds the ones it
// does, then re-reads and fails if they still differ (e.g. a grant made by
// a role `postgres` can't revoke for).
export async function resetPublicSchemaPrivileges(client, recorded) {
  const current = await getPublicSchemaPrivileges(client)
  if (current.owner !== recorded.owner) {
    await client.query(`alter schema public owner to ${quoteIdent(recorded.owner)}`)
  }
  const wanted = recorded.grants.filter((grant) => grant.grantee !== recorded.owner)
  const wantedKeys = new Set(wanted.map(grantKey))
  const have = (await getPublicSchemaPrivileges(client)).grants.filter((grant) => grant.grantee !== recorded.owner)
  for (const grant of have) {
    if (!wantedKeys.has(grantKey(grant))) {
      await client.query(`revoke ${grant.privilege.toLowerCase()} on schema public from ${roleSql(grant.grantee)} cascade`)
    }
  }
  for (const { grantee, privilege, grantable } of wanted) {
    if (!['USAGE', 'CREATE'].includes(privilege)) throw new Error(`Unexpected schema privilege ${privilege}`)
    await client.query(
      `grant ${privilege.toLowerCase()} on schema public to ${roleSql(grantee)}${grantable ? ' with grant option' : ''}`,
    )
  }
  const after = (await getPublicSchemaPrivileges(client)).grants.filter((grant) => grant.grantee !== recorded.owner)
  const afterKeys = after.map(grantKey).sort()
  if (afterKeys.join() !== [...wantedKeys].sort().join()) {
    throw new Error(
      `Could not make the public schema's grants match the archive. Expected ${[...wantedKeys].sort().join(', ')}; ` +
        `got ${afterKeys.join(', ')}.`,
    )
  }
}

const DEFAULT_ACL_OBJECT_TYPES = { r: 'tables', S: 'sequences', f: 'functions', T: 'types' }

// Clears the restoring role's own default privileges in public, so the
// ones schema.sql re-adds (prod's) end up as the exact set. A role may
// always change its own default privileges. supabase_admin's are left as
// they are -- `postgres` can't change them.
export async function clearOwnDefaultPrivileges(client) {
  const { rows } = await client.query(
    `select d.defaclobjtype as objtype,
            case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee
     from pg_default_acl d
     cross join lateral aclexplode(d.defaclacl) a
     where d.defaclrole = current_user::regrole and d.defaclnamespace = 'public'::regnamespace
     group by 1, 2`,
  )
  for (const { objtype, grantee } of rows) {
    const objects = DEFAULT_ACL_OBJECT_TYPES[objtype]
    if (!objects) throw new Error(`Unexpected default privilege object type ${objtype}`)
    await client.query(`alter default privileges in schema public revoke all on ${objects} from ${roleSql(grantee)}`)
  }
}

// supabase_admin's default privileges in public, one sorted entry per
// grant (so the order grants were made in doesn't matter). The backup
// records prod's; the restore keeps the target's own (it can't change
// them) and warns if they differ from prod's.
export async function getSupabaseAdminDefaultPrivileges(client) {
  const { rows } = await client.query(
    `select d.defaclobjtype::text || ':' ||
            case a.grantee when 0 then 'PUBLIC' else a.grantee::regrole::text end || ':' ||
            a.privilege_type || case when a.is_grantable then '*' else '' end as entry
     from pg_default_acl d, aclexplode(d.defaclacl) a
     where d.defaclrole = to_regrole('supabase_admin') and d.defaclnamespace = 'public'::regnamespace
     order by 1`,
  )
  return rows.map((row) => row.entry)
}
