/**
 * Reference rows every installation needs: the provisional sector taxonomy, the approved
 * sources and the initial methodology versions. Idempotent.
 */
import { sql } from "drizzle-orm";
import type { DB } from "./client";
import { sectors, sources, pipelineVersions } from "./schema";
import { ensureLiveOpportunity } from "@/seed/live";

export const SECTORS = [
  { slug: "ai-computing", name: "AI and computing", color: "sector-1", sortOrder: 1 },
  { slug: "robotics-automation", name: "Robotics and industrial automation", color: "sector-2", sortOrder: 2 },
  { slug: "bio-health", name: "Biology and healthcare", color: "sector-3", sortOrder: 3 },
  { slug: "energy-climate", name: "Energy and climate", color: "sector-4", sortOrder: 4 },
  { slug: "materials-manufacturing", name: "Materials and manufacturing", color: "sector-5", sortOrder: 5 },
  { slug: "space-defense-infra", name: "Space, defense and infrastructure", color: "sector-6", sortOrder: 6 },
] as const;

export const SOURCES = [
  {
    key: "arxiv",
    name: "arXiv",
    kind: "preprint",
    termsUrl: "https://info.arxiv.org/help/api/tou.html",
    accessNotes: "Official Atom API. Metadata and abstracts only. At most one request every 3 seconds.",
    minIntervalMs: 3100,
    enabled: true,
  },
  {
    key: "openalex",
    name: "OpenAlex",
    kind: "scholarly_metadata",
    termsUrl: "https://help.openalex.org/api/authentication/",
    accessNotes: "CC0 metadata. Free key needed for cursor paging; free keys carry a $1/day usage budget.",
    minIntervalMs: 150,
    enabled: true,
  },
  {
    key: "github",
    name: "GitHub",
    kind: "code",
    termsUrl: "https://docs.github.com/en/rest",
    accessNotes: "REST API, public repository metadata only. Repository code is never executed.",
    minIntervalMs: 1000,
    enabled: true,
  },
  {
    key: "demo",
    name: "Demo data (not real)",
    kind: "demo",
    termsUrl: null,
    accessNotes: "Fictional records for design review. Always labelled DEMO.",
    minIntervalMs: 0,
    enabled: false,
    isDemo: true,
  },
] as const;

export const BASELINE_PIPELINES = [
  { stage: "ingest", name: "ingest-v1", provider: "heuristic", config: { dedupe: "identifier+hash+shingle", shingleK: 5, syndicationJaccard: 0.6 } },
  { stage: "triage", name: "triage-offline-v1", provider: "offline", config: { note: "keyword relevance only; no model" } },
  { stage: "extract", name: "extract-claude-v1", provider: "anthropic", model: "claude-sonnet-5-5", config: { batch: true } },
  { stage: "score", name: "score-v0-hypothesis", provider: "heuristic", config: { note: "initial weights are hypotheses, not calibrated" } },
  { stage: "alert", name: "alert-v1", provider: "heuristic", config: { threshold: 0.7, dailyBudget: 2 } },
] as const;

export async function ensureBaseline(d: DB) {
  for (const s of SECTORS) {
    await d.insert(sectors).values(s).onConflictDoNothing({ target: sectors.slug });
  }
  for (const s of SOURCES) {
    await d
      .insert(sources)
      .values({ ...s, isDemo: "isDemo" in s ? s.isDemo : false })
      .onConflictDoNothing({ target: sources.key });
  }
  for (const p of BASELINE_PIPELINES) {
    await d
      .insert(pipelineVersions)
      .values({ ...p, model: "model" in p ? p.model : null, approvedAt: sql`now()` })
      .onConflictDoNothing();
  }
  await ensureLiveOpportunity(d);
}
