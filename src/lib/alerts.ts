/**
 * Alerts: detection and delivery are separate.
 *
 * detect() writes or updates an alert_event keyed by the underlying development (dedupeKey), so
 * ten articles about one result update one event instead of creating ten alerts. A correction or
 * retraction bumps the revision, which may justify one follow-up notification.
 *
 * deliver() decides per event revision whether to notify now, hold for quiet hours, defer to the
 * digest (over budget or below threshold), or only log (test mode). A unique index guarantees at
 * most one notification per (event, revision, kind), which makes delivery idempotent under retries.
 */
import { and, eq, gte, sql } from "drizzle-orm";
import type { DB } from "@/db/client";
import { alertEvents, notificationSettings, notifications } from "@/db/schema";

export type AlertScores = { urgency: number; novelty: number; impact: number; evidence: number; relevance: number };

export type DetectInput = {
  dedupeKey: string;
  category: string;
  title: string;
  whatHappened: string;
  whyItMatters: string;
  whatIsNew: string;
  independentOrigins: number;
  caveat?: string | null;
  scores: AlertScores;
  opportunityId?: string | null;
  thesisId?: string | null;
  documentIds: string[];
  status?: "open" | "corrected" | "retracted";
  isDemo?: boolean;
};

export async function detect(d: DB, input: DetectInput) {
  return d.transaction(async (tx) => {
    const [existing] = await tx.select().from(alertEvents).where(eq(alertEvents.dedupeKey, input.dedupeKey)).for("update");
    if (!existing) {
      const [row] = await tx.insert(alertEvents).values({ ...input, status: input.status ?? "open" }).returning();
      return { event: row!, change: "created" as const };
    }
    const docs = Array.from(new Set([...existing.documentIds, ...input.documentIds]));
    const statusChanged = (input.status ?? existing.status) !== existing.status;
    const materially =
      statusChanged || input.independentOrigins > existing.independentOrigins || input.whatHappened !== existing.whatHappened;
    const [row] = await tx
      .update(alertEvents)
      .set({
        documentIds: docs,
        independentOrigins: Math.max(existing.independentOrigins, input.independentOrigins),
        whatHappened: input.whatHappened,
        whatIsNew: input.whatIsNew,
        caveat: input.caveat ?? existing.caveat,
        scores: input.scores,
        status: input.status ?? existing.status,
        revision: materially ? existing.revision + 1 : existing.revision,
        updatedAt: sql`now()`,
      })
      .where(eq(alertEvents.id, existing.id))
      .returning();
    return { event: row!, change: materially ? ("revised" as const) : ("merged" as const) };
  });
}

export type Settings = { quietStart: string; quietEnd: string; dailyBudget: number; threshold: number; timezone: string };

/** Minutes since local midnight in a timezone. */
export function localMinutes(now: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")!.value);
  const m = Number(parts.find((p) => p.type === "minute")!.value);
  return h * 60 + m;
}

export function inQuietHours(now: Date, s: Pick<Settings, "quietStart" | "quietEnd" | "timezone">): boolean {
  const toMin = (hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return h! * 60 + m!;
  };
  const t = localMinutes(now, s.timezone);
  const a = toMin(s.quietStart);
  const b = toMin(s.quietEnd);
  return a <= b ? t >= a && t < b : t >= a || t < b; // window may wrap midnight
}

/**
 * Priority needs every factor, not just urgency: a weak-evidence or stale item cannot reach the
 * threshold on hype alone. Geometric mean penalises any single low factor.
 */
export function priority(s: AlertScores): number {
  const f = [s.urgency, s.novelty, s.impact, s.evidence, s.relevance].map((x) => Math.max(0.01, Math.min(1, x)));
  return Math.exp(f.reduce((a, x) => a + Math.log(x), 0) / f.length);
}

export type Decision = { action: "send" | "held_quiet_hours" | "over_budget" | "below_threshold" | "test_logged"; reason: string };

export function decide(
  ev: { scores: AlertScores; status: string; revision: number },
  s: Settings,
  ctx: { now: Date; sentToday: number; testMode: boolean },
): Decision {
  const p = priority(ev.scores);
  const isCorrection = ev.status !== "open" && ev.revision > 1;
  if (!isCorrection && p < s.threshold) return { action: "below_threshold", reason: `priority ${p.toFixed(2)} < threshold ${s.threshold}; goes to digest` };
  if (!isCorrection && ctx.sentToday >= s.dailyBudget) return { action: "over_budget", reason: `daily budget of ${s.dailyBudget} used; goes to digest` };
  if (inQuietHours(ctx.now, s)) return { action: "held_quiet_hours", reason: `quiet hours ${s.quietStart}–${s.quietEnd}` };
  if (ctx.testMode) return { action: "test_logged", reason: `test mode: would send (priority ${p.toFixed(2)})` };
  return { action: "send", reason: isCorrection ? `correction to an alert you received (${ev.status})` : `priority ${p.toFixed(2)} ≥ ${s.threshold}` };
}

export interface Channel {
  name: string;
  send(payload: { title: string; body: string; url: string }): Promise<void>;
}

export async function deliver(
  d: DB,
  eventId: string,
  opts: { ownerId: string; timezone: string; channel: Channel | null; appOrigin: string; now?: Date; testMode?: boolean },
) {
  const now = opts.now ?? new Date();
  const [ev] = await d.select().from(alertEvents).where(eq(alertEvents.id, eventId));
  if (!ev) throw new Error("alert event not found");
  const [st] = await d.select().from(notificationSettings).where(eq(notificationSettings.ownerId, opts.ownerId));
  const settings: Settings = {
    quietStart: st?.quietStart ?? "22:00",
    quietEnd: st?.quietEnd ?? "07:00",
    dailyBudget: st?.dailyBudget ?? 2,
    threshold: st?.threshold ?? 0.7,
    timezone: opts.timezone,
  };
  const testMode = opts.testMode ?? !(st?.enabled && opts.channel);
  const dayAgo = new Date(now.getTime() - 86400_000);
  const [{ n } = { n: 0 }] = await d
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.kind, "immediate"), gte(notifications.createdAt, dayAgo), sql`${notifications.status} in ('sent','test_logged')`));
  const decision = decide(ev, settings, { now, sentToday: n, testMode });
  const url = `${opts.appOrigin}/alerts/${ev.id}`;
  const payload = {
    title: ev.status === "open" ? ev.title : `${ev.status.toUpperCase()}: ${ev.title}`,
    body: `${ev.whatIsNew}\n${ev.independentOrigins} independent origin(s). ${ev.caveat ?? ""}`.trim(),
    url,
  };
  const [row] = await d
    .insert(notifications)
    .values({
      alertEventId: ev.id,
      alertRevision: ev.revision,
      kind: "immediate",
      channel: opts.channel?.name ?? "none",
      status: decision.action === "send" ? "queued" : decision.action,
      reason: decision.reason,
      payload,
      createdAt: now,
    })
    .onConflictDoNothing()
    .returning();
  if (!row) return { status: "already_handled" as const, decision };
  if (decision.action !== "send" || !opts.channel) return { status: row.status, decision };
  try {
    await opts.channel.send(payload);
    await d.update(notifications).set({ status: "sent", sentAt: now, attempts: 1 }).where(eq(notifications.id, row.id));
    return { status: "sent" as const, decision };
  } catch (e) {
    await d
      .update(notifications)
      .set({ status: "failed", attempts: 1, lastError: (e as Error).message.slice(0, 500) })
      .where(eq(notifications.id, row.id));
    return { status: "failed" as const, decision };
  }
}

/** Retries failed deliveries with a cap; after maxAttempts the notification is dead-lettered. */
export async function retryFailed(d: DB, channel: Channel, maxAttempts = 5) {
  const failed = await d.select().from(notifications).where(eq(notifications.status, "failed"));
  for (const n of failed) {
    try {
      await channel.send(n.payload as { title: string; body: string; url: string });
      await d.update(notifications).set({ status: "sent", sentAt: new Date(), attempts: n.attempts + 1 }).where(eq(notifications.id, n.id));
    } catch (e) {
      const attempts = n.attempts + 1;
      await d
        .update(notifications)
        .set({ status: attempts >= maxAttempts ? "dead" : "failed", attempts, lastError: (e as Error).message.slice(0, 500) })
        .where(eq(notifications.id, n.id));
    }
  }
}
