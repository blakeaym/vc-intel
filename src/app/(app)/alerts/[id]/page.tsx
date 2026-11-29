import Link from "next/link";
import { notFound } from "next/navigation";
import { eq, inArray, desc } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { priority } from "@/lib/alerts";
import { Ago, Button, DateText, DemoBadge, ExternalLink, PageHeader, Panel, ScoreBar } from "@/components/ui";
import { alertFeedback } from "../../actions";

const VERDICTS = [
  ["useful", "Useful"],
  ["already_knew", "Already knew"],
  ["too_noisy", "Too noisy"],
  ["wrong", "Wrong"],
  ["follow_up", "Follow up"],
] as const;

export default async function AlertDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const d = db();
  const [e] = await d.select().from(s.alertEvents).where(eq(s.alertEvents.id, id));
  if (!e) notFound();
  const docs = e.documentIds.length ? await d.select().from(s.documents).where(inArray(s.documents.id, e.documentIds)) : [];
  const [opp] = e.opportunityId ? await d.select().from(s.opportunities).where(eq(s.opportunities.id, e.opportunityId)) : [];
  const [thesis] = e.thesisId ? await d.select().from(s.theses).where(eq(s.theses.id, e.thesisId)) : [];
  const fb = await d.select().from(s.notificationFeedback).where(eq(s.notificationFeedback.alertEventId, id)).orderBy(desc(s.notificationFeedback.createdAt));
  const p = priority(e.scores);

  return (
    <>
      <PageHeader title={e.title} subtitle={<>{e.category.replace(/_/g, " ")} · revision {e.revision} · updated <Ago date={e.updatedAt} /></>}>
        <DemoBadge show={e.isDemo} />
      </PageHeader>
      {e.status !== "open" && <p className="mb-4 rounded-md border border-bad/40 px-3 py-2 text-[13px] text-bad">This event was {e.status}. Earlier alerts about it may be wrong.</p>}
      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <Panel>
          <dl className="space-y-3 text-[13.5px]">
            <div><dt className="eyebrow">What happened</dt><dd>{e.whatHappened}</dd></div>
            <div><dt className="eyebrow">What is actually new</dt><dd>{e.whatIsNew}</dd></div>
            <div><dt className="eyebrow">Why it matters</dt><dd>{e.whyItMatters}</dd></div>
            <div>
              <dt className="eyebrow">Independent support</dt>
              <dd>
                {e.independentOrigins} independent origin{e.independentOrigins === 1 ? "" : "s"}
                {e.independentOrigins === 1 && <span className="text-ink-3"> (not independently confirmed)</span>}
              </dd>
            </div>
            {e.caveat && <div><dt className="eyebrow">Major caveat</dt><dd>{e.caveat}</dd></div>}
            <div>
              <dt className="eyebrow">Affects</dt>
              <dd>
                {opp && <Link href={`/opportunities/${opp.slug}`} className="underline underline-offset-2">{opp.title}</Link>}
                {thesis && <> · thesis: <Link href="/theses" className="underline underline-offset-2">{thesis.title}</Link></>}
                {!opp && !thesis && <span className="text-ink-3">Nothing linked</span>}
              </dd>
            </div>
            <div>
              <dt className="eyebrow">Sources</dt>
              <dd>
                {docs.length === 0 ? <span className="text-ink-3">None linked</span> : (
                  <ul className="list-disc pl-4">
                    {docs.map((x) => (
                      <li key={x.id}><ExternalLink href={x.canonicalUrl}>{x.title}</ExternalLink> <span className="text-[11.5px] text-ink-3">first seen <DateText date={x.firstSeenAt} /></span></li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
          </dl>
        </Panel>
        <div className="space-y-5">
          <Panel title="Why you would receive this" eyebrow={`Priority ${p.toFixed(2)} (geometric mean)`}>
            <div className="space-y-1.5">
              {(Object.entries(e.scores) as [string, number][]).map(([k, v]) => <ScoreBar key={k} label={k[0]!.toUpperCase() + k.slice(1)} value={v} />)}
            </div>
            <p className="mt-2 text-[11.5px] text-ink-3">Every factor counts. Urgency alone cannot lift weak evidence over your threshold.</p>
          </Panel>
          <Panel title="Feedback">
            <div className="flex flex-wrap gap-1.5">
              {VERDICTS.map(([v, l]) => (
                <form key={v} action={alertFeedback}>
                  <input type="hidden" name="alertEventId" value={e.id} />
                  <input type="hidden" name="verdict" value={v} />
                  <Button>{l}</Button>
                </form>
              ))}
            </div>
            {fb.length > 0 && <p className="mt-2 text-[12px] text-ink-2">Recorded: {fb.map((f) => f.verdict.replace("_", " ")).join(", ")}</p>}
          </Panel>
        </div>
      </div>
    </>
  );
}
