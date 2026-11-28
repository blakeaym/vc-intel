/**
 * Explainable dimensions, never one "opportunity score".
 *
 * Each dimension returns a value in [0, 1] or null ("not enough evidence"), plus the exact
 * inputs and formula used. Weights and thresholds are hypotheses (methodology score-v0) and are
 * not calibrated probabilities. Dimensions that need model-extracted or user-entered evidence
 * stay null until that evidence exists, rather than being guessed from volume.
 */
import { and, eq, gte, lte, sql } from "drizzle-orm";
import type { DB } from "@/db/client";
import { documents, opportunityDocuments, pipelineVersions, scoreSnapshots } from "@/db/schema";
import { opportunityEvidenceAt } from "./timecut";

export const DIMENSIONS = [
  { key: "technical_progress", label: "Technical progress", needs: "extracted measured results" },
  { key: "commercial_readiness", label: "Commercial readiness", needs: "deployment and customer evidence" },
  { key: "evidence_strength", label: "Evidence strength", needs: "at least 2 claims" },
  { key: "independent_adoption", label: "Independent adoption", needs: "observed adoption claims from distinct origins" },
  { key: "economic_leverage", label: "Economic leverage", needs: "cost or performance metrics" },
  { key: "attention", label: "Attention", needs: "linked documents" },
  { key: "momentum", label: "Momentum", needs: "linked documents in two windows" },
  { key: "uncertainty", label: "Uncertainty", needs: "at least 2 claims" },
  { key: "relevance", label: "Relevance to you", needs: "your stated interests" },
] as const;
export type DimensionKey = (typeof DIMENSIONS)[number]["key"];

export type DimensionResult = { value: number | null; inputs: Record<string, unknown> };

const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** Pure: evidence strength from claims at the cutoff. */
export function evidenceStrength(ev: { label: string; originId: string | null; stance: string }[]): DimensionResult {
  const supporting = ev.filter((e) => e.stance !== "context");
  if (supporting.length < 2) return { value: null, inputs: { claims: supporting.length, reason: "fewer than 2 claims" } };
  const origins = new Set(supporting.map((e) => e.originId).filter(Boolean)).size;
  const observed = supporting.filter((e) => e.label === "observed_fact").length / supporting.length;
  // Saturates around 6 independent origins. Observed facts count more than reported claims.
  const originTerm = Math.log(1 + origins) / Math.log(7);
  const value = clamp(0.6 * originTerm + 0.4 * observed);
  return { value, inputs: { independentOrigins: origins, claims: supporting.length, observedShare: observed, formula: "0.6*ln(1+origins)/ln(7) + 0.4*observedShare" } };
}

/** Pure: uncertainty rises with contrary evidence and with few claims. */
export function uncertainty(ev: { stance: string }[]): DimensionResult {
  const n = ev.filter((e) => e.stance !== "context").length;
  if (n < 2) return { value: null, inputs: { claims: n, reason: "fewer than 2 claims" } };
  const contra = ev.filter((e) => e.stance === "contradicts").length;
  const value = clamp(0.5 * (contra / n) * 2 + 0.5 / Math.sqrt(n));
  return { value, inputs: { claims: n, contradicting: contra, formula: "min(1, contraShare + 0.5/sqrt(n))" } };
}

/** Pure: momentum compares independent origins in the latest window with the previous one. */
export function momentum(recentOrigins: number, priorOrigins: number, windowDays: number): DimensionResult {
  if (recentOrigins + priorOrigins < 3) return { value: null, inputs: { recentOrigins, priorOrigins, reason: "fewer than 3 origins across both windows" } };
  if (priorOrigins === 0) return { value: null, inputs: { recentOrigins, priorOrigins, reason: "no activity in the prior window to compare against" } };
  const ratio = (recentOrigins + 1) / (priorOrigins + 1);
  const value = clamp(0.5 + Math.log2(ratio) / 4); // 0.5 = flat; doubling = 0.75
  return { value, inputs: { recentOrigins, priorOrigins, windowDays, ratio, formula: "0.5 + log2((recent+1)/(prior+1))/4" } };
}

/** Attention is volume, deliberately including duplicates; it is shown apart from progress. */
export function attention(docsLastWindow: number): DimensionResult {
  if (docsLastWindow === 0) return { value: null, inputs: { documents: 0 } };
  return { value: clamp(Math.log10(1 + docsLastWindow) / 2), inputs: { documents: docsLastWindow, formula: "log10(1+docs)/2 (100 docs = 1.0)" } };
}

export async function computeScores(d: DB, opportunityId: string, cutoff: Date, windowDays = 90) {
  const ev = await opportunityEvidenceAt(d, opportunityId, cutoff);
  const w = windowDays * 86400_000;
  const windowCount = async (from: Date, to: Date, distinctOrigins: boolean) => {
    const [r] = await d
      .select({
        n: distinctOrigins ? sql<number>`count(distinct ${documents.originId})::int` : sql<number>`count(*)::int`,
      })
      .from(opportunityDocuments)
      .innerJoin(documents, eq(documents.id, opportunityDocuments.documentId))
      .where(
        and(
          eq(opportunityDocuments.opportunityId, opportunityId),
          // Window on when things happened (event, else publication), but only among documents the
          // system already knew at the cutoff. Using discovery time here would make a first-day
          // backfill look like an explosion of momentum.
          sql`coalesce(${documents.eventAt}, ${documents.publishedAt}) >= ${from.toISOString()}`,
          sql`coalesce(${documents.eventAt}, ${documents.publishedAt}) <= ${to.toISOString()}`,
          lte(documents.firstSeenAt, cutoff),
          lte(opportunityDocuments.addedAt, cutoff),
        ),
      );
    return r?.n ?? 0;
  };
  const recentStart = new Date(cutoff.getTime() - w);
  const priorStart = new Date(cutoff.getTime() - 2 * w);
  const results: Record<DimensionKey, DimensionResult> = {
    technical_progress: { value: null, inputs: { reason: "needs extracted, comparable measured results" } },
    commercial_readiness: { value: null, inputs: { reason: "needs deployment or customer evidence" } },
    evidence_strength: evidenceStrength(ev.map((e) => ({ label: e.label, originId: e.originId, stance: e.stance }))),
    independent_adoption: { value: null, inputs: { reason: "needs observed adoption claims" } },
    economic_leverage: { value: null, inputs: { reason: "needs cost or performance metrics" } },
    attention: attention(await windowCount(recentStart, cutoff, false)),
    momentum: momentum(await windowCount(recentStart, cutoff, true), await windowCount(priorStart, recentStart, true), windowDays),
    uncertainty: uncertainty(ev),
    relevance: { value: null, inputs: { reason: "set your interests in settings" } },
  };
  return results;
}

/** Appends a snapshot per dimension. Old snapshots are never changed. */
export async function snapshotScores(d: DB, opportunityId: string, cutoff = new Date()) {
  const [pv] = await d.select().from(pipelineVersions).where(and(eq(pipelineVersions.stage, "score"), eq(pipelineVersions.status, "active"))).limit(1);
  const res = await computeScores(d, opportunityId, cutoff);
  await d.insert(scoreSnapshots).values(
    Object.entries(res).map(([dimension, r]) => ({
      opportunityId,
      dimension,
      value: r.value,
      inputs: r.inputs,
      methodologyVersionId: pv?.id ?? null,
      computedAt: cutoff,
    })),
  );
  return res;
}
