# CI/CD workflows

Two GitHub Actions workflows, all under `.github/workflows/`.

## `ci.yml`

Runs on every PR into `main` or `staging`: `npm ci`, `npm run lint`, `npm run build`, `npm run test`. The job is named `lint-test-build` — that's the exact name required by `main`'s branch protection status check (see [README.md](./README.md)).

Pinned to Node 24 via `actions/setup-node`, not Node 20. `actions/setup-node` silently substitutes the runner's ambient pre-installed Node build when asked for a version it considers deprecated, rather than erroring — that ambient build had a broken `worker_threads.markAsUncloneable`, which `undici` (a `jsdom` dependency, used by the Vitest/jsdom test environment) calls unconditionally. The result was every test file failing identically with `webidl.util.markAsUncloneable is not a function`, only in CI, never locally (where Node 24 was already explicitly installed, not substituted). Pinning an explicit, currently-supported version makes `setup-node` actually install that Node rather than falling back to whatever the runner happens to have.

## `deploy-migrations.yml`

Runs on a push to `staging` or `main` that touches `supabase/migrations/**`, or manually via `workflow_dispatch`. Two jobs, gated by `github.ref`:

- `deploy-staging` (`if: github.ref == 'refs/heads/staging'`) — runs under the `staging` Environment.
- `deploy-production` (`if: github.ref == 'refs/heads/main'`) — runs under the `production` Environment, which sits behind the required-reviewer approval gate (see [environments.md](./environments.md)).

Both jobs run `supabase db push --yes --db-url "$SUPABASE_DB_URL"`. `--yes` answers the CLI's confirmation prompt, which a CI run has no terminal to answer; without it the push stops before applying anything. See [environments.md](./environments.md) for why `--db-url` is used instead of `supabase link`, and why `SUPABASE_DB_URL` must be the pooler connection string.

`deploy-production` has one extra final step, "Remind to refresh the production backup". It writes a line to `$GITHUB_STEP_SUMMARY` telling the developer to run the freshness check and refresh the backup if it is stale. The step runs neither script and holds no production credentials. The reasoning is in [backups.md](./backups.md#why-nothing-runs-in-ci).

`workflow_dispatch` exists so the workflow can be run manually against a live project without needing an actual migration-file change to satisfy the path filter — useful the first time a brand-new hosted project needs its first migrations pushed, since nothing in `supabase/migrations/` changes on a day you're only setting up the project.
