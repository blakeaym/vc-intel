import { eq, sql } from "drizzle-orm";
import { createDb, type DB } from "../src/db/client";
import { sources, themes, sectors, opportunities } from "../src/db/schema";
import type { NormalizedItem } from "../src/lib/ingest/types";

export const TEST_URL = process.env.TEST_DATABASE_URL ?? "postgres://vcintel:vcintel@127.0.0.1:5432/vcintel_test";

let shared: DB | undefined;
export function testDb(): DB {
  shared ??= createDb(TEST_URL);
  return shared;
}

/** Wipe mutable data between tests (append-only tables are truncated, which triggers do not block). */
export async function reset(d: DB) {
  await d.execute(sql`truncate documents, document_versions, origins, claims, entities, entity_mentions, edges,
    opportunities, opportunity_evidence, opportunity_documents, opportunity_entities, score_snapshots, company_concepts,
    theses, thesis_events, forecasts, forecast_events, notes, watchlist, alert_events, notification_settings,
    notifications, notification_feedback, research_jobs, usage_ledger, retro_cases, methodology_changes,
    sessions, passkeys, auth_challenges, users, themes cascade`);
  await d.update(sources).set({ cursor: null, lastError: null, lastErrorAt: null, lastSuccessAt: null });
}

export async function sourceId(d: DB, key: string) {
  const [s] = await d.select().from(sources).where(eq(sources.key, key));
  return s!.id;
}

export function item(over: Partial<NormalizedItem> = {}): NormalizedItem {
  return {
    externalIds: { arxiv: "2401.00001" },
    canonicalUrl: "https://arxiv.org/abs/2401.00001",
    docType: "preprint",
    title: "Below-threshold surface code memory on a superconducting processor",
    authors: [{ name: "A. Researcher" }],
    publishedAt: new Date("2024-01-02T00:00:00Z"),
    excerpt:
      "We report a logical memory whose error rate decreases as the code distance increases from five to seven, operating below the surface code threshold with real-time decoding.",
    rights: { access: "metadata_only" },
    ...over,
  };
}

export async function makeOpportunity(d: DB) {
  const [sec] = await d.select().from(sectors).limit(1);
  const [th] = await d.insert(themes).values({ sectorId: sec!.id, slug: `t-${Math.random()}`, name: "Theme" }).returning();
  const [op] = await d.insert(opportunities).values({ themeId: th!.id, slug: `o-${Math.random()}`, title: "Opp", summary: "s" }).returning();
  return op!;
}

/** Drizzle wraps driver errors; the database's own message is on .cause. */
export async function dbError(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const err = e as Error & { cause?: Error };
    return `${err.message} ${err.cause?.message ?? ""}`;
  }
  throw new Error("expected the database to reject the statement");
}
