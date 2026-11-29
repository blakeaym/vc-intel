/**
 * Background worker: scheduled, bounded ingestion and alert delivery. Runs as its own process
 * (npm run worker) so research continues if the web app or a notification channel is down.
 */
import "@/lib/load-env";
import { PgBoss } from "pg-boss";
import { db } from "@/db/client";
import { WATCH_QUERIES } from "@/config/watch";
import { adapterFor } from "@/lib/ingest/registry";
import { createIngestJob, runIngestJob } from "@/lib/ingest/runner";
import { linkRecentDocuments } from "@/lib/ingest/link";
import { log } from "@/lib/log";

const TZ = process.env.OWNER_TIMEZONE ?? "America/New_York";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const boss = new PgBoss(url);
  boss.on("error", (e) => log.error("pg-boss", { error: String(e) }));
  await boss.start();

  await boss.createQueue("dead-letter");
  await boss.createQueue("ingest", { retryLimit: 3, retryBackoff: true, deadLetter: "dead-letter" });

  // Daily at 05:00 local time, one bounded job per watch query.
  for (const w of WATCH_QUERIES) {
    await boss.schedule("ingest", "0 5 * * *", { watchId: w.id }, { tz: TZ, key: w.id });
  }

  await boss.work<{ watchId: string }>("ingest", async (jobs) => {
    for (const j of jobs) {
      const w = WATCH_QUERIES.find((x) => x.id === j.data.watchId);
      if (!w) continue;
      const day = new Date().toISOString().slice(0, 10);
      const started = new Date();
      // Idempotency key: one run per watch query per day, even if the schedule fires twice.
      const job = await createIngestJob(db(), { sourceKey: w.sourceKey, query: w.query }, { maxDocuments: w.maxDocuments, timeLimitSec: 600, idempotencyKey: `${w.id}:${day}` });
      const done = await runIngestJob(db(), job.id, adapterFor(w.sourceKey));
      const linked = await linkRecentDocuments(db(), w.opportunitySlug, w.sourceKey, started);
      log.info("ingest finished", { watch: w.id, status: done.status, ...done.progress, linked });
      if (done.status === "failed") throw new Error(done.error ?? "ingest failed");
    }
  });

  await boss.work("dead-letter", async (jobs) => {
    for (const j of jobs) log.error("dead-lettered job", { id: j.id, data: j.data });
  });

  log.info("worker started", { tz: TZ, schedules: WATCH_QUERIES.length });
  const stop = async () => {
    await boss.stop();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

main().catch((e) => {
  log.error("worker crashed", { error: String(e) });
  process.exit(1);
});
