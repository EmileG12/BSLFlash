# Environments & secrets

Two GitHub Environments exist (Settings → Environments): `staging` and `production`. [`deploy-migrations.yml`](./ci-cd.md) is the only workflow that references either — a job declaring `environment: production` can only read `production`'s own secrets, never `staging`'s, and vice versa.

## `staging` Environment

- Secret: `SUPABASE_DB_URL` — the staging Supabase project's pooler connection string.
- No protection rules. A push to `staging` deploys migrations automatically.

## `production` Environment

- Secret: `SUPABASE_DB_URL` — the production Supabase project's pooler connection string.
- Protection rule: **required reviewers** (the repo owner). This is the manual-approval gate — a push to `main` that touches `supabase/migrations/**` triggers the job, but it sits waiting for approval before it ever runs against the live database.

Both `SUPABASE_DB_URL` values must be the **pooler** connection string (Session mode), not the direct `db.<ref>.supabase.co` host — the direct host only resolves over IPv6 on free-tier projects, and GitHub-hosted runners have no IPv6 connectivity, so it would time out in CI despite working from a local machine.

## Why `SUPABASE_ACCESS_TOKEN`/`SUPABASE_PROJECT_REF` aren't used

An earlier version of `deploy-migrations.yml` used `supabase link --project-ref <ref>` before `db push`, authenticated via a `SUPABASE_ACCESS_TOKEN` personal access token. `link` calls Supabase's Management API, which requires that token to be scoped with Read on Project Settings/API Keys/API Key Secrets — unnecessary complexity for a job that only ever pushes migrations. `db push --db-url <connection-string>` connects straight to Postgres and skips the Management API (and the token-scoping question) entirely.
