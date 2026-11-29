# Runbook

## Architecture

The app is a modular monolith in a single repository, deployed as two processes that share one Postgres:

- **web**: `npm run build && npm start` (Next.js). It serves the UI, server actions and auth.
- **worker**: `npm run worker`. pg-boss runs scheduled, bounded ingestion and keeps its own tables in the `pgboss` schema.

Neither process holds state outside Postgres, so either can be restarted at any time.

## Deploying (needs your approval: creates paid resources)

The recommended setup is Fly.io (web + worker machines) with Neon Postgres. An alternative is a single VPS running Docker Compose. Steps for Fly + Neon:

1. Create a Neon project and copy its pooled connection string.
2. `fly launch --no-deploy`, then define two process groups: `web = "npm start"` and `worker = "npm run worker"`.
3. Set secrets on the host. They never go in the repo or in chat:
   `fly secrets set DATABASE_URL=... SETUP_TOKEN=... APP_ORIGIN=https://<app>.fly.dev RP_ID=<app>.fly.dev MONTHLY_SPEND_CAP_USD=150 KILL_SWITCH=1 NOTIFY_MODE=test`
4. Run `fly deploy`, then `fly ssh console -C "npm run db:migrate"`.
5. Open `/setup?token=...`, create your passkey, then **rotate `SETUP_TOKEN`** to a new random value.

`ALLOW_DEV_LOGIN` must never be set in production. The code refuses it anyway when `NODE_ENV=production`.

## Backups and restore

- Neon provides point-in-time restore. Also take a nightly logical dump to object storage:
  `pg_dump --format=custom --no-owner "$DATABASE_URL" > vcintel-$(date +%F).dump`
- **Test a restore** before you rely on backups, and repeat it monthly:
  ```bash
  createdb vcintel_restore_check
  pg_restore --no-owner --dbname=vcintel_restore_check vcintel-YYYY-MM-DD.dump
  psql vcintel_restore_check -c "select count(*) from forecasts; select count(*) from documents;"
  dropdb vcintel_restore_check
  ```
- `npm run export` writes a JSON export of your own research (theses, forecasts with history, notes, evidence). Keep a copy outside the database.

## Spend controls

- `KILL_SWITCH=1` (the default) blocks every paid model call before it is made.
- `MONTHLY_SPEND_CAP_USD` is checked against the append-only usage ledger before each call.
- Each research job has its own `budget_usd`, enforced the same way.
- Also set a hard spend limit in the Anthropic Console as an outer guard.

## Incidents

| Symptom | Check | Action |
| --- | --- | --- |
| Source shows "stale" | Data and operations, then Last error | Check the source's status page and rate limits. Jobs retry three times with backoff, then dead-letter. |
| Ingest job stuck "running" | `research_jobs` | Cancel it from Data and operations. The next scheduled run resumes from the checkpointed cursor. |
| Unexpected spend | `usage_ledger` grouped by `operation` and `job_id` | Set `KILL_SWITCH=1` and restart. |
| Notification failures | Notifications, then Delivery history | Research continues regardless. Failed sends retry, then go to `dead`. |

## Methodology changes

Ranking rules, prompts and watch queries are versioned (`pipeline_versions`, `src/config/watch.ts`). A change is first proposed in `methodology_changes`, then evaluated on held-out periods and across sectors, and only goes live after you approve it. Roll back by marking the previous version active again.
