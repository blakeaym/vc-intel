import { beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { forecasts, forecastEvents, scoreSnapshots, usageLedger, documents } from "../src/db/schema";
import { createForecast, forecastState, resolveForecast, reviseForecast, brier } from "../src/lib/forecasts";
import { upsertItem } from "../src/lib/ingest/store";
import { dbError, makeOpportunity, reset, sourceId, testDb, item } from "./helpers";

const d = testDb();
beforeEach(() => reset(d));

const future = new Date(Date.now() + 365 * 86400_000);
const base = {
  author: "user" as const,
  text: "A logical qubit below threshold is shown at distance 9",
  resolutionCriteria: "A peer-reviewed or preprint result reports d=9 logical error below d=7.",
  horizonAt: future,
  probability: 0.4,
};

describe("forecast ledger", () => {
  it("rejects UPDATE and DELETE on forecasts at the database level", async () => {
    const f = await createForecast(d, base);
    expect(await dbError(d.update(forecasts).set({ text: "rewritten history" }).where(eq(forecasts.id, f.id)))).toMatch(/append-only/);
    expect(await dbError(d.delete(forecasts).where(eq(forecasts.id, f.id)))).toMatch(/append-only/);
    const [still] = await d.select().from(forecasts).where(eq(forecasts.id, f.id));
    expect(still!.text).toBe(base.text);
  });

  it("rejects mutation of forecast events, score snapshots and the usage ledger", async () => {
    const f = await createForecast(d, base);
    expect(await dbError(d.update(forecastEvents).set({ reason: "x" }).where(eq(forecastEvents.forecastId, f.id)))).toMatch(/append-only/);
    const op = await makeOpportunity(d);
    await d.insert(scoreSnapshots).values({ opportunityId: op.id, dimension: "attention", value: 0.3, inputs: {} });
    expect(await dbError(d.update(scoreSnapshots).set({ value: 0.9 }))).toMatch(/append-only/);
    await d.insert(usageLedger).values({ provider: "x", operation: "y", costUsd: "1" });
    expect(await dbError(d.delete(usageLedger))).toMatch(/append-only/);
  });

  it("records revisions as separate dated events and derives current state", async () => {
    const f = await createForecast(d, base);
    await reviseForecast(d, f.id, { probability: 0.55, reason: "independent replication reported" });
    const s = await forecastState(d, f.id);
    expect(s.probability).toBe(0.55);
    expect(s.forecast.probability).toBe(0.4); // original preserved
    expect(s.events.map((e) => e.kind)).toEqual(["note", "revision"]);
  });

  it("requires evidence to resolve, and forbids revising after resolution", async () => {
    const f = await createForecast(d, base);
    await expect(resolveForecast(d, f.id, { status: "resolved_yes", reason: "r", documentIds: [] })).rejects.toThrow(/evidence/);
    const doc = await upsertItem(d, await sourceId(d, "arxiv"), item());
    await resolveForecast(d, f.id, { status: "resolved_yes", reason: "reported", documentIds: [doc.documentId] });
    await expect(reviseForecast(d, f.id, { probability: 0.9, reason: "hindsight" })).rejects.toThrow(/resolved/);
    expect((await forecastState(d, f.id)).status).toBe("resolved_yes");
  });

  it("allows 'not publicly observable' without evidence and keeps pending forecasts pending", async () => {
    const f = await createForecast(d, base);
    expect((await forecastState(d, f.id)).status).toBe("pending");
    await resolveForecast(d, f.id, { status: "not_publicly_observable", reason: "private company metrics", documentIds: [] });
    expect((await forecastState(d, f.id)).status).toBe("not_publicly_observable");
  });

  it("rejects horizons in the past and out-of-range probabilities", async () => {
    await expect(createForecast(d, { ...base, horizonAt: new Date("2020-01-01") })).rejects.toThrow(/future/);
    await expect(createForecast(d, { ...base, probability: 1.5 })).rejects.toThrow();
  });

  it("first_seen_at on documents can never be moved", async () => {
    const r = await upsertItem(d, await sourceId(d, "arxiv"), item());
    expect(await dbError(d.update(documents).set({ firstSeenAt: new Date("2015-01-01") }).where(eq(documents.id, r.documentId)),
    )).toMatch(/immutable/);
    await d.update(documents).set({ title: "edited title" }).where(eq(documents.id, r.documentId)); // other fields fine
  });

  it("computes Brier scores", () => {
    expect(brier([])).toBeNull();
    expect(brier([{ p: 1, outcome: true }, { p: 0, outcome: false }])).toBe(0);
    expect(brier([{ p: 0.5, outcome: true }])).toBe(0.25);
  });

  it("truncate in test reset still works (sanity)", async () => {
    await d.execute(sql`select 1`);
  });
});
