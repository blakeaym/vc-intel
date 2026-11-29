# vc-intel

A private research terminal for spotting emerging technologies, the people building them, and the companies they make possible. The system is built around evidence and provenance, not a feed.

**Status: version 1 (Milestone 1 plus the offline parts of Milestone 2).** The app ships the schema, ingestion, private auth and all eight views. Demo data is clearly labelled. One real opportunity, quantum error correction below threshold, is wired to live watch queries. Paid model extraction and real notifications are built but **off** until you approve them.

## What is in here

| Area | Where | Notes |
| --- | --- | --- |
| Schema | `src/db/schema.ts`, `src/db/migrations/` | Postgres. Forecasts, forecast events, thesis conviction history, score snapshots and the usage ledger are append-only, and the database itself rejects UPDATE/DELETE on them. `documents.first_seen_at` is immutable. |
| Ingestion | `src/lib/ingest/` | Adapters for arXiv, OpenAlex and GitHub. Writes are validated and idempotent. Deduplication runs at three levels: same URL, shared identifier (DOI, arXiv id, repo) and near-duplicate text. Ten syndicated copies count as one origin. Jobs are bounded, checkpointed, resumable and cancellable. |
| Outbound safety | `src/lib/http.ts` | Only https to allow-listed hosts. No redirects, bounded size and time, per-host pacing, and retries with backoff. |
| Model adapter | `src/lib/llm/` | Typed (Zod) outputs. Retrieved text is passed only as quoted data. Every quote is checked against the source. Every call goes through the spend cap, the kill switch and the per-job budget, then lands in the ledger. |
| Point-in-time | `src/lib/timecut.ts` | Views "as known at T" are based on discovery time, never publication time. A later retraction cannot leak into an earlier view. |
| Scoring | `src/lib/scoring.ts` | Nine separate dimensions, each returning its inputs and formula. There is no combined score, and a dimension shows `null` ("not enough evidence") rather than a guess. |
| Alerts | `src/lib/alerts.ts` | Detection is kept apart from delivery. Repeated reports dedupe into one event, and corrections create a new revision. Delivery respects quiet hours and the daily budget, sends at most once per revision, and retries before dead-lettering. Test mode is the default. |
| Auth | `src/lib/auth/`, `src/proxy.ts` | Passkeys (WebAuthn) for a single owner. Sessions live on the server and are stored as hashes. Every page, action and route checks the session against the database. |
| Worker | `src/worker/` | pg-boss schedules a daily bounded ingest for each watch query (`src/config/watch.ts`). |
| Views | `src/app/(app)/` | Overview, opportunity map (with a time slider), opportunity dossier, people and companies, theses and forecasts, retrospective lab, notifications, data and operations. |

## Run locally

Requires Node 22+ and Postgres 16.

```bash
cp .env.example .env          # then edit; never commit .env
createdb vcintel              # or point DATABASE_URL at any Postgres
npm install
npm run db:migrate            # schema, triggers, sources, sectors, the live QEC opportunity
npm run db:seed-demo          # optional: fictional DEMO records for design review
npm run dev                   # http://localhost:3000
npm run worker                # in a second terminal: scheduled ingestion
```

First sign-in: set `SETUP_TOKEN` in `.env` to a random string of at least 24 characters, open `/setup?token=<it>`, and create a passkey. For local design review only, `ALLOW_DEV_LOGIN=1` adds a dev sign-in button. It is refused when `NODE_ENV=production`.

Every `npm run` script reads `.env` from the folder you run it in, so run commands from the repo root. Values already set in your shell take precedence over the file.

### Windows (PowerShell)

1. Install Node 22 LTS from [nodejs.org](https://nodejs.org) and Docker Desktop. Close and reopen PowerShell, then check with `node -v`, which should print v22 or later. If you use conda, `(base)` may put an older Node first on your PATH. Run `conda deactivate`, or check which Node runs with `where.exe node`.
2. Start Postgres in Docker:

   ```powershell
   docker run -d --name vcintel-db -p 5432:5432 -e POSTGRES_USER=vcintel -e POSTGRES_PASSWORD=vcintel -e POSTGRES_DB=vcintel postgres:16
   ```

3. Set up and run:

   ```powershell
   Copy-Item .env.example .env      # then set ALLOW_DEV_LOGIN=1 for a local look
   npm install
   npm run db:migrate
   npm run db:seed-demo             # optional demo records
   npm run dev                      # http://localhost:3000
   ```

`npm install` refuses to run on Node versions older than 22 (see `.npmrc`). The scripts also stop with a clear message on an old Node. If you installed on an old Node before, delete `node_modules` (`Remove-Item -Recurse -Force node_modules`) and run `npm install` again.

Useful commands:

```bash
npm test                          # 61 tests against a throwaway database (vcintel_test)
npm run ingest:once -- qec-arxiv 50   # bounded manual ingest of one watch query
npm run scores:snapshot           # append a score snapshot for live opportunities
npm run export                    # JSON export of theses, forecasts, notes, evidence
npm run db:seed-demo -- --remove  # delete all DEMO records; live data untouched
```

## Turning on paid and outbound features (not on yet)

These all stay off until you decide to turn them on:

1. **Model extraction.** Set `ANTHROPIC_API_KEY` in the host's secret store, keep `MONTHLY_SPEND_CAP_USD`, and set `KILL_SWITCH=0`. Also set a spend limit in the Anthropic Console.
2. **Notifications.** Choose a channel in Notifications, approve one test send, then set `NOTIFY_MODE=live`.
3. **Hosting.** See `docs/RUNBOOK.md`.

## Sources and terms

| Source | Access | Terms checked |
| --- | --- | --- |
| arXiv | Official API. Metadata and abstracts only, at most 1 request every 3 seconds, one connection. Metadata is CC0. | [arXiv API terms](https://info.arxiv.org/help/api/tou.html), 2026-11-28 |
| OpenAlex | Free key needed for cursor paging. Free keys get a $1/day usage budget. Metadata is CC0. | [OpenAlex auth docs](https://help.openalex.org/api/authentication/), 2026-11-28 |
| GitHub | REST search API, public repository metadata only. Code is never downloaded or executed. | [GitHub REST docs](https://docs.github.com/en/rest) |
