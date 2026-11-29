/**
 * Point-in-time views for honest replay.
 *
 * "Known at T" means the system had discovered it by T: documents by first_seen_at, claims and
 * edges by created_at, scores by computed_at. Publication dates are never used as the cutoff,
 * because a paper published in 2019 but first ingested today was not known to the system in 2019.
 * Records first seen after T are excluded, as are later retractions' effects (a retraction made
 * after T is invisible at T, which is the point).
 */
import { and, desc, eq, lte, sql } from "drizzle-orm";
import type { DB } from "@/db/client";
import { claims, documents, opportunityDocuments, opportunityEvidence, scoreSnapshots } from "@/db/schema";

export async function documentsKnownAt(d: DB, cutoff: Date, opts: { includeDemo?: boolean } = {}) {
  const conds = [lte(documents.firstSeenAt, cutoff)];
  if (!opts.includeDemo) conds.push(eq(documents.isDemo, false));
  return d
    .select({
      id: documents.id,
      title: documents.title,
      publishedAt: documents.publishedAt,
      firstSeenAt: documents.firstSeenAt,
      originId: documents.originId,
      // A retraction counts only if it was known by the cutoff.
      retractedKnown: sql<boolean>`(${documents.retractedAt} is not null and ${documents.retractedAt} <= ${cutoff.toISOString()})`,
    })
    .from(documents)
    .where(and(...conds));
}

export async function opportunityEvidenceAt(d: DB, opportunityId: string, cutoff: Date) {
  return d
    .select({
      claimId: claims.id,
      text: claims.text,
      label: claims.label,
      stance: opportunityEvidence.stance,
      documentId: documents.id,
      originId: documents.originId,
      firstSeenAt: documents.firstSeenAt,
      claimCreatedAt: claims.createdAt,
    })
    .from(opportunityEvidence)
    .innerJoin(claims, eq(claims.id, opportunityEvidence.claimId))
    .leftJoin(documents, eq(documents.id, claims.documentId))
    .where(
      and(
        eq(opportunityEvidence.opportunityId, opportunityId),
        lte(opportunityEvidence.addedAt, cutoff),
        lte(claims.createdAt, cutoff),
        sql`(${documents.id} is null or ${documents.firstSeenAt} <= ${cutoff.toISOString()})`,
      ),
    );
}

/** Independent confirmations = distinct origins, not documents. */
export async function independentOriginsAt(d: DB, opportunityId: string, cutoff: Date): Promise<number> {
  const [r] = await d
    .select({ n: sql<number>`count(distinct ${documents.originId})::int` })
    .from(opportunityDocuments)
    .innerJoin(documents, eq(documents.id, opportunityDocuments.documentId))
    .where(
      and(
        eq(opportunityDocuments.opportunityId, opportunityId),
        lte(documents.firstSeenAt, cutoff),
        lte(opportunityDocuments.addedAt, cutoff),
      ),
    );
  return r?.n ?? 0;
}

/** Latest score per dimension as it stood at the cutoff. */
export async function scoresAt(d: DB, opportunityId: string, cutoff: Date) {
  const rows = await d
    .select()
    .from(scoreSnapshots)
    .where(and(eq(scoreSnapshots.opportunityId, opportunityId), lte(scoreSnapshots.computedAt, cutoff)))
    .orderBy(desc(scoreSnapshots.computedAt));
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(r.dimension)) latest.set(r.dimension, r);
  return latest;
}
