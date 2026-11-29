/**
 * Immutable forecast ledger.
 * A forecast row is written once (the DB rejects UPDATE/DELETE). Revisions and resolutions are
 * forecast_events; the current state is derived from them, so history can never be rewritten.
 */
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "@/db/client";
import { forecastEvents, forecasts } from "@/db/schema";

export const NewForecast = z.object({
  author: z.enum(["user", "system"]),
  text: z.string().trim().min(10).max(1000),
  resolutionCriteria: z.string().trim().min(10).max(2000),
  horizonAt: z.coerce.date(),
  probability: z.number().min(0).max(1).nullable().optional(),
  claimIds: z.array(z.uuid()).default([]),
  documentIds: z.array(z.uuid()).default([]),
  opportunityId: z.uuid().nullable().optional(),
  thesisId: z.uuid().nullable().optional(),
  pipelineVersionId: z.uuid().nullable().optional(),
  ownerId: z.uuid().nullable().optional(),
});

export async function createForecast(d: DB, input: z.input<typeof NewForecast>, now = new Date()) {
  const f = NewForecast.parse(input);
  if (f.horizonAt <= now) throw new Error("forecast horizon must be in the future");
  const [row] = await d
    .insert(forecasts)
    .values({
      ownerId: f.ownerId ?? null,
      author: f.author,
      text: f.text,
      resolutionCriteria: f.resolutionCriteria,
      horizonAt: f.horizonAt,
      probability: f.probability ?? null,
      evidenceSnapshot: { claimIds: f.claimIds, documentIds: f.documentIds, capturedAt: now.toISOString() },
      pipelineVersionId: f.pipelineVersionId ?? null,
      opportunityId: f.opportunityId ?? null,
      thesisId: f.thesisId ?? null,
      createdAt: now,
    })
    .returning();
  await d.insert(forecastEvents).values({ forecastId: row!.id, kind: "note", status: "pending", reason: "created", createdAt: now });
  return row!;
}

export async function reviseForecast(d: DB, forecastId: string, rev: { probability: number | null; reason: string; documentIds?: string[] }) {
  if (!rev.reason.trim()) throw new Error("a revision needs a reason");
  const state = await forecastState(d, forecastId);
  if (state.status !== "pending") throw new Error("resolved forecasts cannot be revised");
  const [e] = await d
    .insert(forecastEvents)
    .values({ forecastId, kind: "revision", probability: rev.probability, status: "pending", reason: rev.reason, evidenceDocumentIds: rev.documentIds ?? [] })
    .returning();
  return e!;
}

export const RESOLUTIONS = ["resolved_yes", "resolved_no", "ambiguous", "not_publicly_observable"] as const;

export async function resolveForecast(
  d: DB,
  forecastId: string,
  res: { status: (typeof RESOLUTIONS)[number]; reason: string; documentIds: string[] },
) {
  const state = await forecastState(d, forecastId);
  if (state.status !== "pending") throw new Error("forecast already resolved");
  if (res.status !== "not_publicly_observable" && res.documentIds.length === 0) {
    throw new Error("a resolution needs evidence documents");
  }
  const [e] = await d
    .insert(forecastEvents)
    .values({ forecastId, kind: "resolution", status: res.status, reason: res.reason, evidenceDocumentIds: res.documentIds })
    .returning();
  return e!;
}

export async function forecastState(d: DB, forecastId: string) {
  const [f] = await d.select().from(forecasts).where(eq(forecasts.id, forecastId));
  if (!f) throw new Error("forecast not found");
  const events = await d.select().from(forecastEvents).where(eq(forecastEvents.forecastId, forecastId)).orderBy(asc(forecastEvents.createdAt));
  let probability = f.probability;
  let status = "pending";
  for (const e of events) {
    if (e.kind === "revision") probability = e.probability;
    if (e.kind === "resolution" && e.status) status = e.status;
  }
  return { forecast: f, events, probability, status };
}

/** Brier score over resolved yes/no forecasts that carried a probability. */
export function brier(rows: { p: number; outcome: boolean }[]): number | null {
  if (rows.length === 0) return null;
  return rows.reduce((s, r) => s + (r.p - (r.outcome ? 1 : 0)) ** 2, 0) / rows.length;
}
