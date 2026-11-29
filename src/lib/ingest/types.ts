import { z } from "zod";

/** What every source adapter must produce. Adapters never write to the database themselves. */
export const NormalizedItem = z.object({
  externalIds: z.record(z.string(), z.string()),
  canonicalUrl: z.url(),
  docType: z.enum(["preprint", "paper", "repo", "release", "article", "press_release"]),
  title: z.string().min(1),
  authors: z.array(z.object({ name: z.string(), affiliation: z.string().optional(), externalId: z.string().optional() })),
  organization: z.string().nullable().optional(),
  publishedAt: z.date().nullable(),
  eventAt: z.date().nullable().optional(),
  excerpt: z.string().nullable(),
  versionLabel: z.string().nullable().optional(),
  rights: z.object({
    license: z.string().optional(),
    access: z.enum(["open", "metadata_only", "restricted"]),
    notes: z.string().optional(),
  }),
  retracted: z.boolean().optional(),
  raw: z.record(z.string(), z.unknown()).optional(),
});
export type NormalizedItem = z.infer<typeof NormalizedItem>;

export type FetchPage = { items: NormalizedItem[]; nextCursor: Record<string, unknown> | null };

export interface SourceAdapter {
  key: string;
  /** Fetch one page. Must be side-effect free apart from HTTP. */
  fetchPage(query: Record<string, unknown>, cursor: Record<string, unknown> | null): Promise<FetchPage>;
}
