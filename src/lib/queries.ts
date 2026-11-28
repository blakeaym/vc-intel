import "server-only";
import { and, desc, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { DIMENSIONS } from "./scoring";

export async function showDemo(): Promise<boolean> {
  return (await cookies()).get("show_demo")?.value !== "0";
}

export type OppRow = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  isDemo: boolean;
  sectorSlug: string;
  sectorName: string;
  sectorColor: string;
  themeName: string;
  lastUpdate: Date | null;
  scores: Record<string, { value: number | null; inputs: Record<string, unknown>; computedAt: Date } | undefined>;
  prevScores: Record<string, number | null | undefined>;
  origins: number;
  documents: number;
};

/** Opportunities with the latest score per dimension as of a date, plus the one before it. */
export async function opportunitiesAsOf(asOf: Date, includeDemo: boolean): Promise<OppRow[]> {
  const d = db();
  const rows = await d
    .select({ o: s.opportunities, t: s.themes, sec: s.sectors })
    .from(s.opportunities)
    .innerJoin(s.themes, eq(s.themes.id, s.opportunities.themeId))
    .innerJoin(s.sectors, eq(s.sectors.id, s.themes.sectorId))
    .where(and(includeDemo ? undefined : eq(s.opportunities.isDemo, false), eq(s.opportunities.status, "tracking"), lte(s.opportunities.createdAt, asOf)));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.o.id);
  const snaps = await d
    .select()
    .from(s.scoreSnapshots)
    .where(and(inArray(s.scoreSnapshots.opportunityId, ids), lte(s.scoreSnapshots.computedAt, asOf)))
    .orderBy(desc(s.scoreSnapshots.computedAt));
  const counts = await d
    .select({
      id: s.opportunityDocuments.opportunityId,
      docs: sql<number>`count(*)::int`,
      origins: sql<number>`count(distinct ${s.documents.originId})::int`,
    })
    .from(s.opportunityDocuments)
    .innerJoin(s.documents, eq(s.documents.id, s.opportunityDocuments.documentId))
    .where(and(inArray(s.opportunityDocuments.opportunityId, ids), lte(s.documents.firstSeenAt, asOf)))
    .groupBy(s.opportunityDocuments.opportunityId);
  return rows.map(({ o, t, sec }) => {
    const mine = snaps.filter((x) => x.opportunityId === o.id);
    const scores: OppRow["scores"] = {};
    const prevScores: OppRow["prevScores"] = {};
    for (const dim of DIMENSIONS) {
      const list = mine.filter((x) => x.dimension === dim.key);
      if (list[0]) scores[dim.key] = { value: list[0].value, inputs: list[0].inputs, computedAt: list[0].computedAt };
      prevScores[dim.key] = list[1]?.value;
    }
    const c = counts.find((x) => x.id === o.id);
    return {
      id: o.id,
      slug: o.slug,
      title: o.title,
      summary: o.summary,
      isDemo: o.isDemo,
      sectorSlug: sec.slug,
      sectorName: sec.name,
      sectorColor: sec.color,
      themeName: t.name,
      lastUpdate: o.lastSubstantiveUpdateAt,
      scores,
      prevScores,
      origins: c?.origins ?? 0,
      documents: c?.docs ?? 0,
    };
  });
}

export async function snapshotDates(includeDemo: boolean): Promise<Date[]> {
  const rows = await db()
    .selectDistinct({ t: sql<string>`date_trunc('day', ${s.scoreSnapshots.computedAt})` })
    .from(s.scoreSnapshots)
    .where(includeDemo ? undefined : eq(s.scoreSnapshots.isDemo, false));
  return rows.map((r) => new Date(r.t)).sort((a, b) => a.getTime() - b.getTime());
}

export async function sinceLastVisit(since: Date | null, includeDemo: boolean) {
  const d = db();
  const from = since ?? new Date(Date.now() - 7 * 86400_000);
  const [docs] = await d
    .select({ n: sql<number>`count(*)::int`, origins: sql<number>`count(distinct ${s.documents.originId})::int` })
    .from(s.documents)
    .where(and(gt(s.documents.firstSeenAt, from), includeDemo ? undefined : eq(s.documents.isDemo, false)));
  const alerts = await d
    .select()
    .from(s.alertEvents)
    .where(and(gt(s.alertEvents.updatedAt, from), includeDemo ? undefined : eq(s.alertEvents.isDemo, false)))
    .orderBy(desc(s.alertEvents.updatedAt))
    .limit(8);
  return { from, newDocuments: docs?.n ?? 0, newOrigins: docs?.origins ?? 0, alerts };
}

export async function sourceHealth() {
  const d = db();
  const srcs = await d.select().from(s.sources).orderBy(s.sources.key);
  const counts = await d
    .select({ id: s.documents.sourceId, n: sql<number>`count(*)::int`, last: sql<string>`max(${s.documents.firstSeenAt})` })
    .from(s.documents)
    .groupBy(s.documents.sourceId);
  return srcs.map((x) => ({ ...x, documents: counts.find((c) => c.id === x.id)?.n ?? 0, lastNewDoc: counts.find((c) => c.id === x.id)?.last ?? null }));
}
