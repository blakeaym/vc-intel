/**
 * Bounded, resumable, cancellable ingestion jobs.
 * A job stops at the first of: max documents, time limit, no further pages, cancellation.
 * The source cursor is checkpointed after every page so a crashed backfill resumes.
 */
import { eq, sql } from "drizzle-orm";
import type { DB } from "@/db/client";
import { pipelineVersions, researchJobs, sources } from "@/db/schema";
import type { SourceAdapter } from "./types";
import { upsertItem } from "./store";
import { and } from "drizzle-orm";

export type IngestScope = { sourceKey: string; query: Record<string, unknown>; resume?: boolean };

export async function createIngestJob(
  d: DB,
  scope: IngestScope,
  limits: { maxDocuments: number; timeLimitSec: number; idempotencyKey?: string },
) {
  const [job] = await d
    .insert(researchJobs)
    .values({
      kind: scope.resume ? "backfill" : "ingest",
      scope,
      maxDocuments: limits.maxDocuments,
      budgetUsd: "0",
      timeLimitSec: limits.timeLimitSec,
      completionCriteria: "max documents reached, source exhausted, or time limit",
      idempotencyKey: limits.idempotencyKey ?? null,
    })
    .onConflictDoNothing({ target: researchJobs.idempotencyKey })
    .returning();
  if (job) return job;
  const [prior] = await d.select().from(researchJobs).where(eq(researchJobs.idempotencyKey, limits.idempotencyKey!));
  return prior!;
}

export async function runIngestJob(d: DB, jobId: string, adapter: SourceAdapter, now: () => Date = () => new Date()) {
  const [job] = await d.select().from(researchJobs).where(eq(researchJobs.id, jobId));
  if (!job) throw new Error("job not found");
  if (job.status !== "queued") return job; // idempotent: never run a job twice
  const scope = job.scope as IngestScope;
  const [source] = await d.select().from(sources).where(eq(sources.key, scope.sourceKey));
  if (!source) throw new Error(`unknown source ${scope.sourceKey}`);
  if (!source.enabled) throw new Error(`source ${source.key} is disabled`);
  const [pv] = await d
    .select()
    .from(pipelineVersions)
    .where(and(eq(pipelineVersions.stage, "ingest"), eq(pipelineVersions.status, "active")))
    .limit(1);

  const started = Date.now();
  await d.update(researchJobs).set({ status: "running", startedAt: now() }).where(eq(researchJobs.id, jobId));
  const progress = { processed: 0, inserted: 0, duplicates: 0, errors: 0, note: "" };
  let cursor = scope.resume ? (source.cursor as Record<string, unknown> | null) : null;
  let status: "succeeded" | "failed" | "cancelled" = "succeeded";
  let error: string | null = null;

  try {
    for (;;) {
      const [cur] = await d.select({ c: researchJobs.cancelRequested }).from(researchJobs).where(eq(researchJobs.id, jobId));
      if (cur?.c) {
        status = "cancelled";
        break;
      }
      if (progress.processed >= job.maxDocuments) {
        progress.note = "stopped at max documents";
        break;
      }
      if ((Date.now() - started) / 1000 > job.timeLimitSec) {
        progress.note = "stopped at time limit";
        break;
      }
      const page = await adapter.fetchPage(scope.query, cursor);
      for (const item of page.items) {
        if (progress.processed >= job.maxDocuments) break;
        progress.processed++;
        try {
          const r = await upsertItem(d, source.id, item, { pipelineVersionId: pv?.id ?? null, now: now() });
          if (r.kind === "inserted") progress.inserted++;
          else progress.duplicates++;
        } catch (e) {
          progress.errors++; // partial failure: keep going, record it
          progress.note = `last item error: ${(e as Error).message.slice(0, 200)}`;
        }
      }
      cursor = page.nextCursor;
      await d.update(sources).set({ cursor }).where(eq(sources.id, source.id)); // checkpoint
      await d.update(researchJobs).set({ progress }).where(eq(researchJobs.id, jobId));
      if (!cursor) {
        progress.note ||= "source exhausted for this query";
        break;
      }
    }
    await d.update(sources).set({ lastSuccessAt: now() }).where(eq(sources.id, source.id));
  } catch (e) {
    status = "failed";
    error = (e as Error).message.slice(0, 1000);
    await d.update(sources).set({ lastErrorAt: now(), lastError: error }).where(eq(sources.id, source.id));
  }
  const [done] = await d
    .update(researchJobs)
    .set({ status, error, progress, finishedAt: now(), spentUsd: sql`${researchJobs.spentUsd}` })
    .where(eq(researchJobs.id, jobId))
    .returning();
  return done!;
}
