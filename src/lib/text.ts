import { createHash } from "node:crypto";

export function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

/** Lowercase, strip markup and punctuation, collapse whitespace. */
export function normalizeText(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/<[^>]*>/g, " ")
    .replace(/\$[^$]*\$/g, " ") // inline TeX
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function contentHash(title: string, body: string | null | undefined): string {
  return sha256(normalizeText(title) + "\n" + normalizeText(body ?? ""));
}

/** Word k-shingles for near-duplicate detection. */
export function shingles(s: string, k = 5): Set<string> {
  const words = normalizeText(s).split(" ").filter(Boolean);
  const out = new Set<string>();
  if (words.length < k) {
    if (words.length) out.add(words.join(" "));
    return out;
  }
  for (let i = 0; i + k <= words.length; i++) out.add(words.slice(i, i + k).join(" "));
  return out;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Collapse whitespace and cap length. External text is always rendered as plain text, never HTML. */
export function cleanExcerpt(s: string | null | undefined, max = 4000): string | null {
  if (!s) return null;
  const t = s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}
