# @spark/market: market pay engine

Proprietary pay benchmarks for Italy from two sources: **job ads that state a pay** (TheirStack, SerpApi
Google Jobs, Apify actors) and the **anonymised pay of customers who consented**. Everything lives in the
`market` schema of a Supabase project, is run by Edge Functions with the service role and pg_cron, and is
never reachable by the app's users. The app reads one table only: `public.benchmarks_cache`
(aggregates above the thresholds).

Nothing here is deployed. No beta project exists yet (owner, 2026-12-15): create one before the first run.

## Layout

```
supabase/migrations/
  …0001_market_schema.sql      schema, settings, geography, ATECO, roles, runs, budget ledger, queue,
                               companies, raw ads, removals, normalised ads, customer pay, benchmarks, alerts
  …0002_market_benchmarks.sql  observations view, compute_benchmarks (thresholds, k-anonymity, confidence,
                               CCNL premium, alerts), propose_roles, role stats, daily costs
  …0003_market_public.sql      public.tenants.benchmark_consent, public.benchmark_export (consenting companies,
                               salted hashes, no names), public.benchmarks_cache, runs bookkeeping, nightly()
  …0004_market_jobs.sql        pg_cron, pgmq, pg_net: queues and schedules (Supabase only)
  …0005_market_seed_roles.sql  the first 50 tech roles (milestone 1)
supabase/functions/
  _shared/                     pure TS (Deno and Node): taxonomy, geography, pay rules, sources, prompt, costs
  market-collect               nightly collection (plan + queue worker), budget per role and provider
  market-ingest-apify          Apify end-of-run webhook (?secret=WEBHOOK_SECRET), idempotent per run
  market-normalize             Claude Opus 5.5 via Message Batches every 15 minutes
  market-enrich                company data provider (to plug in), probable CCNL, re-levelling
  market-internal              customer pay import (benchmark_export → internal_salaries), title mapping
  market-notify                failure / zero-row mails and the Monday summary (SendGrid)
  market-admin                 API of "Ruoli di mercato" (Pannello Spark), audit log
test/                          vitest: pure TS + all SQL on PGlite (no pg_cron / pgmq there)
```

## Rules kept by the code

- Raw ads (`raw_postings.payload`) are never shown to customers nor exported; only aggregates above
  threshold reach `benchmarks_cache` (≥ `min_observations` = 20, cells using customer pay need
  ≥ `min_internal_companies` = 5 distinct companies, every published cell ≥ 3 companies).
- Every ad keeps its source (attribution). TheirStack trial data (`sources.trial`) never enters
  production benchmarks (`settings.environment = 'prod'`). No record-level export anywhere.
- Removal requests (`market.removals`: source, company, website, single ad) flag rows, never delete them.
- Corrections by hand (`postings.manual_override`) are never overwritten and become prompt examples.
- Every job writes `market.runs`; each paid call has one row in `market.cost_ledger` (unique ref), so a
  restarted job never pays twice; the daily budget (`settings.daily_budget_eur`, split by
  `budget_shares`) stops collection and normalisation when reached.
- Levels: L1–L10 = 10-point bands of Spark's job grading points (criteria 30/40/20/10), plus the CCNL
  level when the ad states it; a range (e.g. L3–L4) when the model is unsure.

## Setup of a project

The engine goes in **free's Supabase project** (it reads `app_data` and `tenants`), which belongs to the Supabase account **info@tryspark.it**. The Supabase CLI on the dev machine is logged into another account that must never be touched (owner 2026-12-16): use `scripts/setup.mjs`, which takes a personal access token of the right account and the project ref from the env, refuses the other account's refs and stops if the token sees them:

```
SUPABASE_ACCESS_TOKEN=<token info@tryspark.it> MARKET_PROJECT_REF=<free ref> node packages/market/scripts/setup.mjs --check
… node packages/market/scripts/setup.mjs                 # Vault secrets + migrations
… ANTHROPIC_API_KEY=… SERP_API_KEY=… node packages/market/scripts/setup.mjs --deploy --secrets
```

Generated secrets (internal, salt, admin, webhook) are kept in `packages/market/.env.market` (git-ignored). Daily budget default 10 € (owner 2026-12-16). The manual steps below are what the script does.


1. Supabase project (e.g. `try-spark-beta`) with the core migrations and `multi-tenant/0001_tenants.sql`
   (`benchmark_export` reads `app_data` and `tenants`). Do **not** add `market` to the exposed schemas.
2. Vault secrets (SQL editor):
   ```sql
   select vault.create_secret('https://<ref>.supabase.co', 'market_project_url');
   select vault.create_secret('<random 40 chars>', 'market_internal_secret');
   select vault.create_secret('<random 40 chars>', 'market_salt');
   ```
3. Migrations of this package in order (`supabase db push` with this folder, or the SQL editor).
4. Functions: `supabase functions deploy --project-ref <ref>` from `packages/market` (config.toml sets
   `verify_jwt = false` and the import map). Secrets (`supabase secrets set`):
   `ANTHROPIC_API_KEY`, `THEIRSTACK_API_KEY`, `SERP_API_KEY`, `APIFY_TOKEN`, `WEBHOOK_SECRET`,
   `MARKET_INTERNAL_SECRET` (= the Vault one), `MARKET_ADMIN_SECRET`, `SENDGRID_API_KEY`, `SENDGRID_FROM`,
   `MARKET_ALERT_EMAIL` (gbasso@tryspark.co). A missing source key just skips that source.
5. Spark app that shows "Ruoli di mercato" (today `apps/free`): env `MARKET_ADMIN_SECRET` and, when the
   engine is in another Supabase project, `MARKET_FUNCTIONS_URL=https://<ref>.supabase.co/functions/v1`.
6. In `market.settings`: unit prices of your plans (`prices`), `environment` = `prod` only in production.

## Tests

`npx vitest run packages/market` from the repo root. `WRITE_CCNL=1` regenerates `_shared/ccnlData.ts`
from the CCNL library of `@spark/transparency`.
