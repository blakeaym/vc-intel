import { desc } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { WATCH_QUERIES } from "@/config/watch";
import { killSwitchOn, monthlyCap, monthToDateSpend } from "@/lib/budget";
import { sourceHealth } from "@/lib/queries";
import { Ago, Button, DemoBadge, Empty, ExternalLink, PageHeader, Panel } from "@/components/ui";
import { cancelJob, refreshWatch } from "../actions";

export const metadata = { title: "Data and operations" };

export default async function Ops() {
  const d = db();
  const [sources, jobs, spent] = await Promise.all([sourceHealth(), d.select().from(s.researchJobs).orderBy(desc(s.researchJobs.createdAt)).limit(30), monthToDateSpend(d)]);
  const cap = monthlyCap();
  const kill = killSwitchOn();
  const keyed = Boolean(process.env.ANTHROPIC_API_KEY);
  const stale = (t: Date | null) => !t || Date.now() - t.getTime() > 2 * 86400_000;

  return (
    <>
      <PageHeader title="Data and operations" subtitle="Source health, jobs, spend and controls." />
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Spend this month">
          <div className="num text-[24px]">${spent.toFixed(2)}</div>
          <div className="text-[12px] text-ink-2">of a ${cap.toFixed(0)} cap</div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-rule">
            <div className="h-full bg-ink-2" style={{ width: `${cap ? Math.min(100, (spent / cap) * 100) : 0}%` }} />
          </div>
        </Panel>
        <Panel title="Paid model calls">
          <p className="text-[13px]">{kill ? "Off. The kill switch is on." : "On, within the cap."}</p>
          <p className="mt-1 text-[12px] text-ink-2">Model key: {keyed ? "configured" : "not configured"}. Extraction runs only when a key is set and KILL_SWITCH=0.</p>
        </Panel>
        <Panel title="Notifications">
          <p className="text-[13px]">{(process.env.NOTIFY_MODE ?? "test") === "live" ? "Live mode" : "Test mode: nothing is sent."}</p>
        </Panel>
      </div>

      <Panel title="Sources" className="mt-5">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-[12.5px]">
            <thead className="text-left text-[11px] text-ink-3">
              <tr className="border-b border-rule">
                <th className="py-1.5">Source</th><th>Status</th><th>Documents</th><th>Last success</th><th>Last new document</th><th>Last error</th><th>Terms</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((x) => (
                <tr key={x.id} className="border-b border-rule/60 align-top">
                  <td className="py-1.5 font-medium">{x.name} <DemoBadge show={x.isDemo} /></td>
                  <td>{!x.enabled ? <span className="text-ink-3">disabled</span> : !x.lastSuccessAt ? <span className="text-ink-3">never run</span> : stale(x.lastSuccessAt) ? <span className="text-warn">stale</span> : <span className="text-good">healthy</span>}</td>
                  <td className="num">{x.documents}</td>
                  <td><Ago date={x.lastSuccessAt} /></td>
                  <td><Ago date={x.lastNewDoc ? new Date(x.lastNewDoc) : null} /></td>
                  <td className="max-w-[240px] text-bad">{x.lastError ?? ""}</td>
                  <td>{x.termsUrl && <ExternalLink href={x.termsUrl}>terms</ExternalLink>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11.5px] text-ink-3">Stale means no successful fetch in 48 hours. Coverage is limited to these sources; anything they do not index is invisible to the system.</p>
      </Panel>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1fr_1.4fr]">
        <Panel title="Watch queries" eyebrow="Scheduled daily at 05:00 by the worker" className="min-w-0">
          <ul className="divide-y divide-rule">
            {WATCH_QUERIES.map((w) => (
              <li key={w.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <div className="text-[13px] font-medium">{w.id}</div>
                  <div className="truncate text-[11.5px] text-ink-3" title={JSON.stringify(w.query)}>{w.sourceKey} · max {w.maxDocuments} · {JSON.stringify(w.query)}</div>
                </div>
                <form action={refreshWatch}>
                  <input type="hidden" name="watchId" value={w.id} />
                  <Button title="Fetch up to 50 documents now">Refresh</Button>
                </form>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Research queue and recent jobs" className="min-w-0">
          {jobs.length === 0 ? (
            <Empty>No jobs have run.</Empty>
          ) : (
            <ul className="divide-y divide-rule text-[12.5px]">
              {jobs.map((j) => (
                <li key={j.id} className="flex items-start justify-between gap-3 py-2">
                  <div>
                    <span className={`font-semibold ${j.status === "failed" ? "text-bad" : j.status === "succeeded" ? "text-good" : ""}`}>{j.status}</span> · {j.kind} ·{" "}
                    {(j.scope as { sourceKey?: string }).sourceKey} <Ago date={j.createdAt} />
                    <div className="num text-[11.5px] text-ink-3">
                      {j.progress.processed}/{j.maxDocuments} processed · {j.progress.inserted} new · {j.progress.duplicates} duplicates · {j.progress.errors} errors · ${Number(j.spentUsd).toFixed(2)} of ${Number(j.budgetUsd).toFixed(2)}
                    </div>
                    {j.error && <div className="text-[11.5px] text-bad">{j.error}</div>}
                    {j.progress.note && <div className="text-[11.5px] text-ink-3">{j.progress.note}</div>}
                  </div>
                  {(j.status === "running" || j.status === "queued") && (
                    <form action={cancelJob}>
                      <input type="hidden" name="jobId" value={j.id} />
                      <Button kind="quiet">Cancel</Button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
