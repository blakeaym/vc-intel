/**
 * Writing source items with provenance and duplicate handling.
 *
 * Three levels of "sameness":
 *  1. Same document: same source URL, or a shared strong identifier (DOI, arXiv id, GitHub repo).
 *     Unchanged content is a no-op; changed content becomes a new version row.
 *  2. Same origin: a different document that is not independent evidence, e.g. syndicated copies
 *     of one press release or two write-ups of one result (near-duplicate text).
 *  3. Independent: a new origin.
 * Independence is counted in origins, never in documents.
 */
import { and, eq, sql, or } from "drizzle-orm";
import type { DB } from "@/db/client";
import { documents, documentVersions, origins } from "@/db/schema";
import { contentHash, jaccard, shingles } from "@/lib/text";
import { NormalizedItem } from "./types";

export const STRONG_IDS = ["doi", "arxiv", "github", "pmid"] as const;
export const SYNDICATION_THRESHOLD = 0.6;

export type UpsertOutcome =
  | { kind: "inserted"; documentId: string; originId: string; originKind: "single" | "syndication" }
  | { kind: "duplicate"; documentId: string; via: "url" | "identifier" }
  | { kind: "new_version"; documentId: string };

export async function upsertItem(
  d: DB,
  sourceId: string,
  input: NormalizedItem,
  opts: { pipelineVersionId?: string | null; isDemo?: boolean; now?: Date } = {},
): Promise<UpsertOutcome> {
  const item = NormalizedItem.parse(input); // validate untrusted adapter output
  const hash = contentHash(item.title, item.excerpt);
  const now = opts.now ?? new Date();

  return d.transaction(async (tx) => {
    // Serialize writers on the same identity to keep this idempotent under concurrency.
    const lockKey = item.externalIds.doi ?? item.externalIds.arxiv ?? item.externalIds.github ?? item.canonicalUrl;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${lockKey}))`);

    const idConds = STRONG_IDS.filter((k) => item.externalIds[k]).map(
      (k) => sql`${documents.externalIds} ->> ${k} = ${item.externalIds[k]!}`,
    );
    const [existing] = await tx
      .select()
      .from(documents)
      .where(
        or(
          and(eq(documents.sourceId, sourceId), eq(documents.canonicalUrl, item.canonicalUrl)),
          ...idConds,
        ),
      )
      .limit(1);

    if (existing) {
      const via = existing.sourceId === sourceId && existing.canonicalUrl === item.canonicalUrl ? "url" : "identifier";
      const mergedIds = { ...item.externalIds, ...existing.externalIds };
      const retraction = item.retracted && !existing.retractedAt ? { retractedAt: now, retractionNote: "flagged by source" } : {};
      if (existing.contentHash === hash) {
        await tx
          .update(documents)
          .set({ retrievedAt: now, externalIds: mergedIds, ...retraction })
          .where(eq(documents.id, existing.id));
        return { kind: "duplicate", documentId: existing.id, via } as const;
      }
      // Only the same source may revise content; another source's copy of the same identifier
      // is recorded as a duplicate so the canonical text is not overwritten by a mirror.
      if (via === "identifier" && existing.sourceId !== sourceId) {
        await tx.update(documents).set({ externalIds: mergedIds, ...retraction }).where(eq(documents.id, existing.id));
        return { kind: "duplicate", documentId: existing.id, via } as const;
      }
      await tx
        .insert(documentVersions)
        .values({
          documentId: existing.id,
          versionLabel: item.versionLabel ?? null,
          contentHash: hash,
          title: item.title,
          excerpt: item.excerpt,
          raw: item.raw ?? null,
          retrievedAt: now,
        })
        .onConflictDoNothing();
      await tx
        .update(documents)
        .set({ title: item.title, excerpt: item.excerpt, contentHash: hash, retrievedAt: now, externalIds: mergedIds, ...retraction })
        .where(eq(documents.id, existing.id));
      return { kind: "new_version", documentId: existing.id } as const;
    }

    // Near-duplicate search: candidates share title terms; compare body shingles.
    const body = `${item.title} ${item.excerpt ?? ""}`;
    const mine = shingles(body);
    const candidates = await tx
      .select({ id: documents.id, title: documents.title, excerpt: documents.excerpt, originId: documents.originId })
      .from(documents)
      .where(sql`"documents"."search" @@ plainto_tsquery('english', ${item.title})`)
      .limit(50);
    let originId: string | null = null;
    let best = 0;
    for (const c of candidates) {
      const j = jaccard(mine, shingles(`${c.title} ${c.excerpt ?? ""}`));
      if (j >= SYNDICATION_THRESHOLD && j > best && c.originId) {
        best = j;
        originId = c.originId;
      }
    }
    let originKind: "single" | "syndication" = "single";
    if (originId) {
      originKind = "syndication";
      await tx.update(origins).set({ kind: "syndication" }).where(eq(origins.id, originId));
    } else {
      const [o] = await tx.insert(origins).values({ kind: "single", label: item.title.slice(0, 200) }).returning();
      originId = o!.id;
    }

    const [doc] = await tx
      .insert(documents)
      .values({
        sourceId,
        externalIds: item.externalIds,
        canonicalUrl: item.canonicalUrl,
        docType: item.docType,
        title: item.title,
        authors: item.authors,
        organization: item.organization ?? null,
        publishedAt: item.publishedAt,
        eventAt: item.eventAt ?? null,
        firstSeenAt: now,
        retrievedAt: now,
        contentHash: hash,
        excerpt: item.excerpt,
        rights: item.rights,
        originId,
        retractedAt: item.retracted ? now : null,
        isDemo: opts.isDemo ?? false,
        ingestPipelineVersionId: opts.pipelineVersionId ?? null,
      })
      .returning({ id: documents.id });
    await tx.insert(documentVersions).values({
      documentId: doc!.id,
      versionLabel: item.versionLabel ?? null,
      contentHash: hash,
      title: item.title,
      excerpt: item.excerpt,
      raw: item.raw ?? null,
      retrievedAt: now,
    });
    return { kind: "inserted", documentId: doc!.id, originId, originKind } as const;
  });
}
