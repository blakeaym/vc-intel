/**
 * Manual, bounded ingestion for one watch query:
 *   npm run ingest:once -- qec-arxiv 50
 * Free sources only. Prints a summary; never runs model extraction.
 */
import "@/lib/load-env";
import { db } from "@/db/client";
import { WATCH_QUERIES } from "@/config/watch";
import { adapterFor } from "@/lib/ingest/registry";
import { createIngestJob, runIngestJob } from "@/lib/ingest/runner";
import { linkRecentDocuments } from "@/lib/ingest/link";

const [watchId, maxArg] = process.argv.slice(2);
const w = WATCH_QUERIES.find((x) => x.id === watchId);
if (!w) {
  console.error(`usage: npm run ingest:once -- <${WATCH_QUERIES.map((x) => x.id).join("|")}> [maxDocuments<=500]`);
  process.exit(2);
}
const max = Math.min(Number(maxArg ?? w.maxDocuments), 500);
const started = new Date();
const job = await createIngestJob(db(), { sourceKey: w.sourceKey, query: w.query }, { maxDocuments: max, timeLimitSec: 900 });
const done = await runIngestJob(db(), job.id, adapterFor(w.sourceKey));
const linked = await linkRecentDocuments(db(), w.opportunitySlug, w.sourceKey, started);
console.log(JSON.stringify({ status: done.status, error: done.error, ...done.progress, linked }, null, 2));
await db().$client.end();
