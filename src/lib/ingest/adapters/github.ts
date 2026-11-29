import { safeFetchText } from "@/lib/http";
import { cleanExcerpt } from "@/lib/text";
import type { FetchPage, NormalizedItem, SourceAdapter } from "../types";

type Repo = {
  full_name: string;
  html_url: string;
  description: string | null;
  owner: { login: string; type?: string };
  created_at: string;
  pushed_at: string;
  stargazers_count: number;
  forks_count: number;
  license: { spdx_id?: string } | null;
  topics?: string[];
  archived?: boolean;
};

/** Metadata only. Repository code is never downloaded or executed. */
export function normalizeRepo(r: Repo): NormalizedItem {
  return {
    externalIds: { github: r.full_name.toLowerCase() },
    canonicalUrl: r.html_url,
    docType: "repo",
    title: r.full_name,
    authors: [{ name: r.owner.login, externalId: `github:${r.owner.login}` }],
    organization: r.owner.type === "Organization" ? r.owner.login : null,
    publishedAt: new Date(r.created_at),
    eventAt: new Date(r.pushed_at),
    excerpt: cleanExcerpt(r.description),
    versionLabel: null,
    rights: { access: "open", license: r.license?.spdx_id ?? undefined, notes: "repository metadata only" },
    raw: { stars: r.stargazers_count, forks: r.forks_count, topics: r.topics ?? [], archived: r.archived ?? false, pushedAt: r.pushed_at },
  };
}

export const githubAdapter = (opts: { token?: string; fetchImpl?: typeof fetch } = {}): SourceAdapter => ({
  key: "github",
  async fetchPage(query, cursor): Promise<FetchPage> {
    const page = Number(cursor?.page ?? 1);
    const params = new URLSearchParams({ q: String(query.q), sort: "updated", order: "desc", per_page: "30", page: String(page) });
    const headers: Record<string, string> = { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" };
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    const { status, text } = await safeFetchText(`https://api.github.com/search/repositories?${params}`, {
      minIntervalMs: opts.token ? 2100 : 6100, // search API: 30/min with token, 10/min without
      headers,
      fetchImpl: opts.fetchImpl,
    });
    if (status !== 200) throw new Error(`GitHub HTTP ${status}: ${text.slice(0, 200)}`);
    const body = JSON.parse(text) as { items: Repo[]; total_count: number };
    const items = body.items.map(normalizeRepo);
    const maxPages = Number(query.maxPages ?? 1);
    return { items, nextCursor: items.length === 30 && page < maxPages ? { page: page + 1 } : null };
  },
});
