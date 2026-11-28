import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseArxivAtom, arxivAdapter } from "../src/lib/ingest/adapters/arxiv";
import { normalizeOpenAlexWork, openalexAdapter, rebuildAbstract } from "../src/lib/ingest/adapters/openalex";
import { normalizeRepo } from "../src/lib/ingest/adapters/github";
import { assertSafeUrl, safeFetchText, UnsafeUrlError } from "../src/lib/http";
import { NormalizedItem } from "../src/lib/ingest/types";

const fx = (f: string) => readFileSync(path.join(import.meta.dirname, "fixtures", f), "utf8");

describe("arXiv adapter", () => {
  it("parses Atom entries with ids, versions, DOIs, affiliations and withdrawals", () => {
    const { items, total } = parseArxivAtom(fx("arxiv-atom.xml"));
    expect(total).toBe(120);
    expect(items).toHaveLength(2);
    const [a, b] = items;
    expect(a!.externalIds).toEqual({ arxiv: "2499.00001", doi: "10.48550/arxiv.2499.00001" });
    expect(a!.versionLabel).toBe("v2");
    expect(a!.canonicalUrl).toBe("https://arxiv.org/abs/2499.00001");
    expect(a!.title).toBe("Fixture paper: logical error suppression with increasing code distance");
    expect(a!.authors[0]).toEqual({ name: "Fixture Author One", affiliation: "Example University" });
    expect(a!.excerpt!.startsWith("FIXTURE.")).toBe(true);
    expect(a!.rights.access).toBe("metadata_only");
    expect(b!.retracted).toBe(true);
    for (const i of items) expect(() => NormalizedItem.parse(i)).not.toThrow();
  });

  it("pages until totalResults and only calls the allow-listed https endpoint", async () => {
    const urls: string[] = [];
    const fake = (async (u: URL) => {
      urls.push(String(u));
      return new Response(fx("arxiv-atom.xml"), { status: 200 });
    }) as unknown as typeof fetch;
    const page = await arxivAdapter(0, fake).fetchPage({ searchQuery: 'all:"surface code"', pageSize: 2 }, null);
    expect(page.nextCursor).toEqual({ start: 2 });
    expect(urls[0]).toMatch(/^https:\/\/export\.arxiv\.org\/api\/query\?/);
  });
});

describe("OpenAlex adapter", () => {
  it("rebuilds inverted-index abstracts", () => {
    expect(rebuildAbstract({ b: [1], a: [0], c: [2, 3] })).toBe("a b c c");
    expect(rebuildAbstract(null)).toBeNull();
  });

  it("normalizes works, derives arXiv ids from arXiv DOIs and flags retractions", () => {
    const body = JSON.parse(fx("openalex-works.json"));
    const a = normalizeOpenAlexWork(body.results[0])!;
    expect(a.externalIds).toEqual({ openalex: "W9990000001", doi: "10.48550/arxiv.2499.00001", arxiv: "2499.00001" });
    expect(a.excerpt).toBe("FIXTURE. logical error falls; logical qubits");
    const b = normalizeOpenAlexWork(body.results[1])!;
    expect(b.retracted).toBe(true);
    expect(b.canonicalUrl).toBe("https://openalex.org/W9990000002");
  });

  it("only uses cursor paging when an API key is configured", async () => {
    const urls: string[] = [];
    const fake = (async (u: URL) => {
      urls.push(String(u));
      return new Response(fx("openalex-works.json"), { status: 200 });
    }) as unknown as typeof fetch;
    const noKey = await openalexAdapter({ minIntervalMs: 0, fetchImpl: fake }).fetchPage({ search: "x" }, null);
    expect(noKey.nextCursor).toBeNull();
    const withKey = await openalexAdapter({ apiKey: "k", minIntervalMs: 0, fetchImpl: fake }).fetchPage({ search: "x" }, null);
    expect(withKey.nextCursor).toEqual({ cursor: "FIXTURE_CURSOR" });
    expect(urls[1]).toContain("cursor=*");
  });
});

describe("GitHub adapter", () => {
  it("normalizes real repository search results as metadata only", () => {
    const body = JSON.parse(fx("github-repos.json"));
    const r = normalizeRepo(body.items[0]);
    expect(r.docType).toBe("repo");
    expect(r.externalIds.github).toBe(body.items[0].full_name.toLowerCase());
    expect(r.raw).toHaveProperty("stars");
    expect(() => NormalizedItem.parse(r)).not.toThrow();
  });
});

describe("outbound URL safety", () => {
  it.each([
    ["http://export.arxiv.org/api/query", /https/],
    ["https://169.254.169.254/latest/meta-data", /allow-listed/],
    ["https://localhost/admin", /allow-listed/],
    ["https://user:pw@api.github.com/", /credentials/],
    ["https://api.github.com:8443/", /port/],
    ["file:///etc/passwd", /https/],
  ])("rejects %s", (u, re) => {
    expect(() => assertSafeUrl(u)).toThrow(re);
  });

  it("refuses redirects instead of following them", async () => {
    const fake = (async () => new Response(null, { status: 302, headers: { location: "https://evil.example" } })) as unknown as typeof fetch;
    await expect(safeFetchText("https://api.github.com/x", { minIntervalMs: 0, fetchImpl: fake })).rejects.toBeInstanceOf(UnsafeUrlError);
  });

  it("retries 429 and 5xx with backoff, then succeeds", async () => {
    let n = 0;
    const fake = (async () => {
      n++;
      return n < 3 ? new Response("busy", { status: 503, headers: { "retry-after": "0.01" } }) : new Response("ok", { status: 200 });
    }) as unknown as typeof fetch;
    const r = await safeFetchText("https://api.github.com/x", { minIntervalMs: 0, fetchImpl: fake });
    expect(r.text).toBe("ok");
    expect(n).toBe(3);
  });
});
