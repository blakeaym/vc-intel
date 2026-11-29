import { XMLParser } from "fast-xml-parser";
import { safeFetchText } from "@/lib/http";
import { cleanExcerpt } from "@/lib/text";
import type { FetchPage, NormalizedItem, SourceAdapter } from "../types";

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", textNodeName: "#text", parseTagValue: false, parseAttributeValue: false });

const arr = <T>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);
const txt = (x: unknown): string => (typeof x === "string" ? x : x && typeof x === "object" && "#text" in x ? String((x as { "#text": unknown })["#text"]) : "");

/** Parse an arXiv Atom feed into normalized items. Exported for offline tests. */
export function parseArxivAtom(xml: string): { items: NormalizedItem[]; total: number } {
  const doc = parser.parse(xml);
  const feed = doc.feed ?? {};
  const total = Number(txt(feed["opensearch:totalResults"])) || 0;
  const items: NormalizedItem[] = [];
  for (const e of arr(feed.entry)) {
    const idUrl = txt(e.id).trim(); // http://arxiv.org/abs/2401.01234v2
    const m = idUrl.match(/abs\/(.+?)(v(\d+))?$/);
    if (!m) continue;
    const arxivId = m[1]!;
    const version = m[2] ?? null;
    const doi = txt(e["arxiv:doi"]).trim();
    const externalIds: Record<string, string> = { arxiv: arxivId };
    if (doi) externalIds.doi = doi.toLowerCase();
    items.push({
      externalIds,
      canonicalUrl: `https://arxiv.org/abs/${arxivId}`,
      docType: "preprint",
      title: txt(e.title).replace(/\s+/g, " ").trim(),
      authors: arr(e.author).map((a: Record<string, unknown>) => ({
        name: txt(a.name).trim(),
        affiliation: txt(a["arxiv:affiliation"]).trim() || undefined,
      })),
      organization: null,
      publishedAt: e.published ? new Date(txt(e.published)) : null,
      eventAt: null,
      excerpt: cleanExcerpt(txt(e.summary)),
      versionLabel: version,
      rights: { access: "metadata_only", notes: "arXiv metadata and abstract; full text not stored" },
      retracted: /withdrawn/i.test(txt(e["arxiv:comment"])),
      raw: {
        updated: txt(e.updated),
        categories: arr(e.category).map((c: Record<string, string>) => c["@_term"]),
        primaryCategory: e["arxiv:primary_category"]?.["@_term"],
        journalRef: txt(e["arxiv:journal_ref"]) || undefined,
        comment: txt(e["arxiv:comment"]) || undefined,
      },
    });
  }
  return { items, total };
}

export const arxivAdapter = (minIntervalMs = 3100, fetchImpl?: typeof fetch): SourceAdapter => ({
  key: "arxiv",
  async fetchPage(query, cursor): Promise<FetchPage> {
    const pageSize = Math.min(Number(query.pageSize ?? 50), 100);
    const start = Number(cursor?.start ?? 0);
    const params = new URLSearchParams({
      search_query: String(query.searchQuery),
      start: String(start),
      max_results: String(pageSize),
      sortBy: "submittedDate",
      sortOrder: "descending",
    });
    const { status, text } = await safeFetchText(`https://export.arxiv.org/api/query?${params}`, { minIntervalMs, fetchImpl });
    if (status !== 200) throw new Error(`arXiv HTTP ${status}`);
    const { items, total } = parseArxivAtom(text);
    const next = start + items.length;
    return { items, nextCursor: items.length > 0 && next < total ? { start: next } : null };
  },
});
