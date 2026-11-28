import { beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { documents, documentVersions, opportunityDocuments, researchJobs } from "../src/db/schema";
import { upsertItem } from "../src/lib/ingest/store";
import { createIngestJob, runIngestJob } from "../src/lib/ingest/runner";
import type { SourceAdapter } from "../src/lib/ingest/types";
import { independentOriginsAt } from "../src/lib/timecut";
import { item, makeOpportunity, reset, sourceId, testDb } from "./helpers";

const d = testDb();
beforeEach(() => reset(d));

const PRESS =
  "Acme Quantum today announced a breakthrough fault tolerant processor that achieves a logical error rate one hundred times lower than previous systems, the company said in a statement on Tuesday, adding that customers will gain access next year.";

describe("deduplication and provenance", () => {
  it("treats a re-fetch of identical content as a duplicate, not a new document", async () => {
    const s = await sourceId(d, "arxiv");
    const a = await upsertItem(d, s, item());
    const b = await upsertItem(d, s, item());
    expect(a.kind).toBe("inserted");
    expect(b).toMatchObject({ kind: "duplicate", via: "url", documentId: a.documentId });
    const [{ n } = { n: -1 }] = await d.select({ n: sql<number>`count(*)::int` }).from(documents);
    expect(n).toBe(1);
  });

  it("records changed content from the same source as a new version, keeping first_seen_at", async () => {
    const s = await sourceId(d, "arxiv");
    const t0 = new Date("2024-01-02T00:00:00Z");
    const a = await upsertItem(d, s, item({ versionLabel: "v1" }), { now: t0 });
    const b = await upsertItem(d, s, item({ versionLabel: "v2", excerpt: "Revised abstract with corrected numbers for distance seven." }), {
      now: new Date("2024-02-01T00:00:00Z"),
    });
    expect(b.kind).toBe("new_version");
    const versions = await d.select().from(documentVersions).where(eq(documentVersions.documentId, a.documentId));
    expect(versions.map((v) => v.versionLabel).sort()).toEqual(["v1", "v2"]);
    const [doc] = await d.select().from(documents).where(eq(documents.id, a.documentId));
    expect(doc!.firstSeenAt.toISOString()).toBe(t0.toISOString());
  });

  it("merges the same paper arriving from another source by shared identifier", async () => {
    const a = await upsertItem(d, await sourceId(d, "arxiv"), item({ externalIds: { arxiv: "2401.00001", doi: "10.1/xyz" } }));
    const b = await upsertItem(
      d,
      await sourceId(d, "openalex"),
      item({ externalIds: { openalex: "W1", doi: "10.1/xyz" }, canonicalUrl: "https://doi.org/10.1/xyz", title: "Different title casing" }),
    );
    expect(b).toMatchObject({ kind: "duplicate", via: "identifier", documentId: a.documentId });
    const [doc] = await d.select().from(documents).where(eq(documents.id, a.documentId));
    expect(doc!.externalIds).toMatchObject({ arxiv: "2401.00001", doi: "10.1/xyz", openalex: "W1" });
    expect(doc!.title).toBe(item().title); // a mirror does not overwrite canonical text
  });

  it("collapses ten syndicated copies of one press release into one origin", async () => {
    const s = await sourceId(d, "github"); // any source; syndication is cross-URL
    const op = await makeOpportunity(d);
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) {
      const r = await upsertItem(
        d,
        s,
        item({
          externalIds: {},
          docType: "article",
          canonicalUrl: `https://news${i}.example.com/story`,
          title: "Acme Quantum announces fault tolerant processor breakthrough",
          excerpt: i % 2 ? PRESS : PRESS + " Shares rose.",
        }),
      );
      ids.push(r.documentId);
      await d.insert(opportunityDocuments).values({ opportunityId: op.id, documentId: r.documentId, method: "manual" });
    }
    const [{ n } = { n: -1 }] = await d.select({ n: sql<number>`count(*)::int` }).from(documents);
    expect(n).toBe(10); // all documents are kept for provenance
    expect(await independentOriginsAt(d, op.id, new Date(Date.now() + 1000))).toBe(1); // but count as one origin

    const other = await upsertItem(
      d,
      s,
      item({ externalIds: {}, docType: "article", canonicalUrl: "https://lab.example.org/replication", title: "Independent group replicates logical error suppression", excerpt: "A separate team at another university measured logical error suppression using a different decoder and hardware platform." }),
    );
    await d.insert(opportunityDocuments).values({ opportunityId: op.id, documentId: other.documentId, method: "manual" });
    expect(await independentOriginsAt(d, op.id, new Date(Date.now() + 1000))).toBe(2);
  });

  it("flags retractions reported by the source", async () => {
    const s = await sourceId(d, "openalex");
    const a = await upsertItem(d, s, item());
    await upsertItem(d, s, item({ retracted: true }));
    const [doc] = await d.select().from(documents).where(eq(documents.id, a.documentId));
    expect(doc!.retractedAt).not.toBeNull();
  });

  it("rejects malformed adapter output instead of storing it", async () => {
    await expect(upsertItem(d, await sourceId(d, "arxiv"), item({ canonicalUrl: "not a url" }))).rejects.toThrow();
  });
});

describe("ingest jobs", () => {
  const fakeAdapter = (pages: number, perPage: number, failOnPage?: number): SourceAdapter & { calls: number } => {
    const a = {
      key: "arxiv",
      calls: 0,
      async fetchPage(_q: Record<string, unknown>, cursor: Record<string, unknown> | null) {
        a.calls++;
        const p = Number(cursor?.p ?? 0);
        if (p === failOnPage) throw new Error("upstream 503");
        const items = Array.from({ length: perPage }, (_, i) =>
          item({
            externalIds: { arxiv: `2401.${p}${i}` },
            canonicalUrl: `https://arxiv.org/abs/2401.${p}${i}`,
            title: `Paper ${p}-${i} on topic number ${p * 100 + i}`,
            excerpt: `Distinct abstract ${p}-${i} about subject ${Math.random()}`,
          }),
        );
        return { items, nextCursor: p + 1 < pages ? { p: p + 1 } : null };
      },
    };
    return a;
  };

  it("stops at max documents, checkpoints the cursor, and never runs the same job twice", async () => {
    const job = await createIngestJob(d, { sourceKey: "arxiv", query: {} }, { maxDocuments: 7, timeLimitSec: 60, idempotencyKey: "k1" });
    const ad = fakeAdapter(5, 3);
    const done = await runIngestJob(d, job.id, ad);
    expect(done.status).toBe("succeeded");
    expect(done.progress.processed).toBe(7);
    const again = await runIngestJob(d, job.id, ad);
    expect(again.status).toBe("succeeded");
    expect(ad.calls).toBe(3); // the second run did nothing
    const dup = await createIngestJob(d, { sourceKey: "arxiv", query: {} }, { maxDocuments: 7, timeLimitSec: 60, idempotencyKey: "k1" });
    expect(dup.id).toBe(job.id);
  });

  it("re-running the same query is idempotent at the document level", async () => {
    for (const key of ["a", "b"]) {
      const job = await createIngestJob(d, { sourceKey: "arxiv", query: {} }, { maxDocuments: 100, timeLimitSec: 60, idempotencyKey: key });
      await runIngestJob(d, job.id, {
        key: "arxiv",
        fetchPage: async () => ({ items: [item(), item({ externalIds: { arxiv: "2401.00002" }, canonicalUrl: "https://arxiv.org/abs/2401.00002", title: "Another paper", excerpt: "Unrelated abstract text here." })], nextCursor: null }),
      });
    }
    const [{ n } = { n: -1 }] = await d.select({ n: sql<number>`count(*)::int` }).from(documents);
    expect(n).toBe(2);
    const jobs = await d.select().from(researchJobs);
    expect(jobs.find((j) => j.idempotencyKey === "b")!.progress).toMatchObject({ inserted: 0, duplicates: 2 });
  });

  it("records a failure, keeps what was ingested, and resumes from the checkpoint", async () => {
    const job = await createIngestJob(d, { sourceKey: "arxiv", query: {} }, { maxDocuments: 100, timeLimitSec: 60 });
    const failed = await runIngestJob(d, job.id, fakeAdapter(4, 2, 2));
    expect(failed.status).toBe("failed");
    expect(failed.error).toMatch(/503/);
    expect(failed.progress.inserted).toBe(4);
    const resume = await createIngestJob(d, { sourceKey: "arxiv", query: {}, resume: true }, { maxDocuments: 100, timeLimitSec: 60 });
    const ok = await runIngestJob(d, resume.id, fakeAdapter(4, 2));
    expect(ok.status).toBe("succeeded");
    expect(ok.progress.inserted).toBe(4); // pages 2 and 3 only
  });

  it("honours cancellation", async () => {
    const job = await createIngestJob(d, { sourceKey: "arxiv", query: {} }, { maxDocuments: 100, timeLimitSec: 60 });
    await d.update(researchJobs).set({ cancelRequested: true }).where(eq(researchJobs.id, job.id));
    const r = await runIngestJob(d, job.id, fakeAdapter(3, 2));
    expect(r.status).toBe("cancelled");
  });
});
