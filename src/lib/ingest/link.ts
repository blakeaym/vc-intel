/**
 * Links documents from a watch query to its opportunity as *candidate* evidence.
 * This is retrieval, not judgment: the link method is recorded, and claims are only created by
 * the extraction stage (model, when enabled) or by the owner.
 */
import { and, eq, gte, sql } from "drizzle-orm";
import type { DB } from "@/db/client";
import { documents, opportunities, opportunityDocuments, sources } from "@/db/schema";

export async function linkRecentDocuments(d: DB, opportunitySlug: string, sourceKey: string, since: Date) {
  const [op] = await d.select().from(opportunities).where(eq(opportunities.slug, opportunitySlug));
  if (!op) return 0;
  const rows = await d
    .select({ id: documents.id })
    .from(documents)
    .innerJoin(sources, eq(sources.id, documents.sourceId))
    .where(and(eq(sources.key, sourceKey), gte(documents.retrievedAt, since), eq(documents.isDemo, false)));
  if (rows.length === 0) return 0;
  const res = await d
    .insert(opportunityDocuments)
    .values(rows.map((r) => ({ opportunityId: op.id, documentId: r.id, method: `watch_query:${sourceKey}` })))
    .onConflictDoNothing()
    .returning();
  if (res.length) await d.update(opportunities).set({ lastSubstantiveUpdateAt: sql`now()` }).where(eq(opportunities.id, op.id));
  return res.length;
}
