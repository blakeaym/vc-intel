/**
 * Spend controls. Every paid call goes through assertCanSpend() first.
 * The kill switch and the monthly cap are read from the environment; spend is computed from the
 * append-only usage ledger, so it cannot be "reset" by editing a counter.
 */
import { eq, sql } from "drizzle-orm";
import type { DB } from "@/db/client";
import { usageLedger, researchJobs } from "@/db/schema";

export class BudgetError extends Error {}

/** USD per million tokens. Source: Anthropic price table (checked 2026-11-28). */
export const PRICES: Record<string, { in: number; out: number }> = {
  "claude-haiku-5-5": { in: 0.1, out: 0.5 },
  "claude-sonnet-5-5": { in: 2, out: 10 },
  "claude-opus-5-5": { in: 4, out: 20 },
};

export function costUsd(model: string, inputTokens: number, outputTokens: number, batch = false): number {
  const p = PRICES[model];
  if (!p) throw new BudgetError(`no price for model ${model}; refusing to call an unpriced model`);
  const c = (inputTokens * p.in + outputTokens * p.out) / 1_000_000;
  return batch ? c / 2 : c;
}

export function killSwitchOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.KILL_SWITCH ?? "1") !== "0";
}

export function monthlyCap(env: NodeJS.ProcessEnv = process.env): number {
  const v = Number(env.MONTHLY_SPEND_CAP_USD ?? "0");
  return Number.isFinite(v) && v > 0 ? v : 0;
}

export async function monthToDateSpend(d: DB, now = new Date()): Promise<number> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [r] = await d
    .select({ s: sql<string>`coalesce(sum(${usageLedger.costUsd}), 0)` })
    .from(usageLedger)
    .where(sql`${usageLedger.createdAt} >= ${start.toISOString()}`);
  return Number(r?.s ?? 0);
}

export async function assertCanSpend(
  d: DB,
  estimateUsd: number,
  opts: { jobId?: string; env?: NodeJS.ProcessEnv; now?: Date } = {},
): Promise<void> {
  const env = opts.env ?? process.env;
  if (killSwitchOn(env)) throw new BudgetError("kill switch is on: paid calls are disabled");
  const cap = monthlyCap(env);
  if (cap <= 0) throw new BudgetError("no monthly spend cap configured");
  const spent = await monthToDateSpend(d, opts.now);
  if (spent + estimateUsd > cap) throw new BudgetError(`monthly cap $${cap} would be exceeded (spent $${spent.toFixed(2)})`);
  if (opts.jobId) {
    const [job] = await d.select().from(researchJobs).where(eq(researchJobs.id, opts.jobId));
    if (job && Number(job.spentUsd) + estimateUsd > Number(job.budgetUsd)) {
      throw new BudgetError(`job budget $${job.budgetUsd} would be exceeded`);
    }
  }
}

export async function recordUsage(
  d: DB,
  u: { provider: string; model: string; operation: string; inputTokens: number; outputTokens: number; costUsd: number; jobId?: string },
) {
  await d.insert(usageLedger).values({ ...u, costUsd: u.costUsd.toFixed(6), jobId: u.jobId ?? null });
  if (u.jobId) {
    await d
      .update(researchJobs)
      .set({ spentUsd: sql`${researchJobs.spentUsd} + ${u.costUsd.toFixed(6)}` })
      .where(eq(researchJobs.id, u.jobId));
  }
}
