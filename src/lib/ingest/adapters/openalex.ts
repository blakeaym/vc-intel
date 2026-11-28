import { safeFetchText } from "@/lib/http";
import { cleanExcerpt } from "@/lib/text";
import type { FetchPage, NormalizedItem, SourceAdapter } from "../types";

/** OpenAlex stores abstracts as an inverted index; rebuild plain text. */
export function rebuildAbstract(inv: Record<string, number[]> | null | undefined): string | null {
  if (!inv) return null;
  const pos: string[] = [];
  for (const [word, idxs] of Object.entries(inv)) for (const i of idxs) pos[i] = word;
  return pos.filter(Boolean).join(" ");
}

type Work = {
  id: string;
  doi?: string | null;
  title?: string | null;
  display_name?: string | null;
  publication_date?: string | null;
  type?: string | null;
  is_retracted?: boolean;
  ids?: Record<string, string>;
  authorships?: { author?: { id?: string; display_name?: string }; institutions?: { display_name?: string }[] }[];
  abstract_inverted_index?: Record<string, number[]> | null;
  primary_location?: { landing_page_url?: string | null; license?: string | null } | null;
  open_access?: { is_oa?: boolean } | null;
};

export function normalizeOpenAlexWork(w: Work): NormalizedItem | null {
  const title = (w.title ?? w.display_name ?? "").trim();
  if (!title) return null;
  const oaId = w.id.replace("https://openalex.org/", "");
  const externalIds: Record<string, string> = { openalex: oaId };
  if (w.doi) externalIds.doi = w.doi.replace(/^https?:\/\/doi\.org\//, "").toLowerCase();
  const arxivDoi = externalIds.doi?.match(/^10\.48550\/arxiv\.(.+)$/);
  if (arxivDoi) externalIds.arxiv = arxivDoi[1]!;
  return {
    externalIds,
    canonicalUrl: w.doi ? `https://doi.org/${externalIds.doi}` : `https://openalex.org/${oaId}`,
    docType: w.type === "preprint" ? "preprint" : "paper",
    title,
    authors: (w.authorships ?? []).map((a) => ({
      name: a.author?.display_name ?? "Unknown",
      externalId: a.author?.id?.replace("https://openalex.org/", ""),
      affiliation: a.institutions?.[0]?.display_name,
    })),
    organization: null,
    publishedAt: w.publication_date ? new Date(w.publication_date + "T00:00:00Z") : null,
    eventAt: null,
    excerpt: cleanExcerpt(rebuildAbstract(w.abstract_inverted_index)),
    versionLabel: null,
    rights: { access: "metadata_only", license: w.primary_location?.license ?? undefined, notes: "OpenAlex metadata is CC0" },
    retracted: Boolean(w.is_retracted),
    raw: { landingPage: w.primary_location?.landing_page_url ?? null, isOa: w.open_access?.is_oa ?? null },
  };
}

export const openalexAdapter = (opts: { apiKey?: string; mailto?: string; minIntervalMs?: number; fetchImpl?: typeof fetch } = {}): SourceAdapter => ({
  key: "openalex",
  async fetchPage(query, cursor): Promise<FetchPage> {
    const params = new URLSearchParams({
      search: String(query.search),
      per_page: String(Math.min(Number(query.pageSize ?? 50), 100)),
      sort: "publication_date:desc",
    });
    if (query.filter) params.set("filter", String(query.filter));
    // Cursor paging needs an API key; without one we fetch a single page.
    if (opts.apiKey) {
      params.set("api_key", opts.apiKey);
      params.set("cursor", String(cursor?.cursor ?? "*"));
    }
    if (opts.mailto) params.set("mailto", opts.mailto);
    const { status, text } = await safeFetchText(`https://api.openalex.org/works?${params}`, {
      minIntervalMs: opts.minIntervalMs ?? 150,
      fetchImpl: opts.fetchImpl,
    });
    if (status !== 200) throw new Error(`OpenAlex HTTP ${status}: ${text.slice(0, 200)}`);
    const body = JSON.parse(text) as { results: Work[]; meta?: { next_cursor?: string | null } };
    const items = body.results.map(normalizeOpenAlexWork).filter((x): x is NormalizedItem => x !== null);
    const next = opts.apiKey ? body.meta?.next_cursor ?? null : null;
    return { items, nextCursor: next ? { cursor: next } : null };
  },
});
