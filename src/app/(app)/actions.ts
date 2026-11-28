"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { requireUser } from "@/lib/auth/current";
import { createForecast, resolveForecast, reviseForecast, RESOLUTIONS } from "@/lib/forecasts";
import { createIngestJob, runIngestJob } from "@/lib/ingest/runner";
import { adapterFor } from "@/lib/ingest/registry";
import { linkRecentDocuments } from "@/lib/ingest/link";
import { WATCH_QUERIES } from "@/config/watch";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function toggleWatch(form: FormData) {
  const u = await requireUser();
  const targetType = z.enum(["opportunity", "entity", "thesis"]).parse(str(form, "targetType"));
  const targetId = z.uuid().parse(str(form, "targetId"));
  const existing = await db()
    .select()
    .from(s.watchlist)
    .where(and(eq(s.watchlist.ownerId, u.id), eq(s.watchlist.targetType, targetType), eq(s.watchlist.targetId, targetId)));
  if (existing.length) await db().delete(s.watchlist).where(eq(s.watchlist.id, existing[0]!.id));
  else await db().insert(s.watchlist).values({ ownerId: u.id, targetType, targetId });
  revalidatePath("/", "layout");
}

export async function addNote(form: FormData) {
  const u = await requireUser();
  const targetType = z.enum(["opportunity", "entity", "thesis", "document"]).parse(str(form, "targetType"));
  const targetId = z.uuid().parse(str(form, "targetId"));
  const body = z.string().min(1).max(10_000).parse(str(form, "body"));
  await db().insert(s.notes).values({ ownerId: u.id, targetType, targetId, body });
  revalidatePath("/", "layout");
}

export async function addForecast(form: FormData) {
  const u = await requireUser();
  const p = str(form, "probability");
  await createForecast(db(), {
    author: "user",
    ownerId: u.id,
    text: str(form, "text"),
    resolutionCriteria: str(form, "criteria"),
    horizonAt: str(form, "horizon"),
    probability: p === "" ? null : Number(p) / 100,
    opportunityId: str(form, "opportunityId") || null,
    thesisId: str(form, "thesisId") || null,
    claimIds: form.getAll("claimId").map(String),
    documentIds: form.getAll("documentId").map(String),
  });
  revalidatePath("/", "layout");
}

export async function addForecastRevision(form: FormData) {
  await requireUser();
  const p = str(form, "probability");
  await reviseForecast(db(), z.uuid().parse(str(form, "forecastId")), { probability: p === "" ? null : Number(p) / 100, reason: str(form, "reason") });
  revalidatePath("/", "layout");
}

export async function addForecastResolution(form: FormData) {
  await requireUser();
  const docs = str(form, "documentIds").split(/[\s,]+/).filter(Boolean);
  await resolveForecast(db(), z.uuid().parse(str(form, "forecastId")), {
    status: z.enum(RESOLUTIONS).parse(str(form, "status")),
    reason: z.string().min(3).parse(str(form, "reason")),
    documentIds: z.array(z.uuid()).parse(docs),
  });
  revalidatePath("/", "layout");
}

export async function addThesis(form: FormData) {
  const u = await requireUser();
  const lines = (k: string) => str(form, k).split("\n").map((x) => x.trim()).filter(Boolean);
  const [t] = await db()
    .insert(s.theses)
    .values({
      ownerId: u.id,
      title: z.string().min(3).max(200).parse(str(form, "title")),
      statement: z.string().min(10).max(5000).parse(str(form, "statement")),
      assumptions: lines("assumptions"),
      openQuestions: lines("questions"),
      opportunityId: str(form, "opportunityId") || null,
    })
    .returning();
  await db().insert(s.thesisEvents).values({ thesisId: t!.id, conviction: z.enum(["low", "medium", "high"]).parse(str(form, "conviction")), reason: "created" });
  revalidatePath("/theses");
}

export async function addConviction(form: FormData) {
  await requireUser();
  await db().insert(s.thesisEvents).values({
    thesisId: z.uuid().parse(str(form, "thesisId")),
    conviction: z.enum(["low", "medium", "high", "abandoned"]).parse(str(form, "conviction")),
    reason: z.string().min(3).max(2000).parse(str(form, "reason")),
  });
  revalidatePath("/theses");
}

export async function alertFeedback(form: FormData) {
  await requireUser();
  await db().insert(s.notificationFeedback).values({
    alertEventId: z.uuid().parse(str(form, "alertEventId")),
    verdict: z.enum(["useful", "already_knew", "too_noisy", "wrong", "follow_up"]).parse(str(form, "verdict")),
  });
  revalidatePath("/alerts");
}

export async function saveNotificationSettings(form: FormData) {
  const u = await requireUser();
  const hhmm = z.string().regex(/^\d{2}:\d{2}$/);
  const values = {
    ownerId: u.id,
    channel: z.enum(["none", "pushover", "webpush", "email"]).parse(str(form, "channel")),
    // Real delivery stays off until the owner approves a test send; this form cannot enable it.
    enabled: false,
    quietStart: hhmm.parse(str(form, "quietStart")),
    quietEnd: hhmm.parse(str(form, "quietEnd")),
    dailyBudget: z.coerce.number().int().min(0).max(20).parse(str(form, "dailyBudget")),
    threshold: z.coerce.number().min(0.3).max(1).parse(str(form, "threshold")),
    digestTime: hhmm.parse(str(form, "digestTime")),
  };
  await db().insert(s.notificationSettings).values(values).onConflictDoUpdate({ target: s.notificationSettings.ownerId, set: values });
  revalidatePath("/alerts");
}

/** Manual refresh of one watch query, bounded to 50 documents. Free sources only. */
export async function refreshWatch(form: FormData) {
  await requireUser();
  const w = WATCH_QUERIES.find((x) => x.id === str(form, "watchId"));
  if (!w) throw new Error("unknown watch query");
  const started = new Date();
  const job = await createIngestJob(db(), { sourceKey: w.sourceKey, query: w.query }, { maxDocuments: 50, timeLimitSec: 120 });
  await runIngestJob(db(), job.id, adapterFor(w.sourceKey));
  await linkRecentDocuments(db(), w.opportunitySlug, w.sourceKey, started);
  revalidatePath("/ops");
}

export async function cancelJob(form: FormData) {
  await requireUser();
  await db().update(s.researchJobs).set({ cancelRequested: true }).where(eq(s.researchJobs.id, z.uuid().parse(str(form, "jobId"))));
  revalidatePath("/ops");
}
