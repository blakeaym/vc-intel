import Link from "next/link";
import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { forecastState } from "@/lib/forecasts";
import { showDemo } from "@/lib/queries";
import { Button, DateText, DemoBadge, Empty, PageHeader, Panel, inputCls } from "@/components/ui";
import { addConviction, addForecast, addThesis } from "../actions";

export const metadata = { title: "Theses and forecasts" };

const CONV: Record<string, string> = { low: "text-ink-3", medium: "text-warn", high: "text-good", abandoned: "text-bad line-through" };

export default async function Theses() {
  const demo = await showDemo();
  const d = db();
  const theses = (await d.select().from(s.theses).orderBy(desc(s.theses.createdAt))).filter((t) => demo || !t.isDemo);
  const events = await d.select().from(s.thesisEvents).orderBy(asc(s.thesisEvents.createdAt));
  const fcs = (await d.select().from(s.forecasts).orderBy(desc(s.forecasts.createdAt))).filter((f) => demo || !f.isDemo);
  const states = await Promise.all(fcs.map((f) => forecastState(d, f.id)));
  const opps = await d.select({ id: s.opportunities.id, title: s.opportunities.title }).from(s.opportunities).where(demo ? undefined : eq(s.opportunities.isDemo, false));
  const pending = states.filter((x) => x.status === "pending");
  const resolved = states.filter((x) => x.status !== "pending");
  const defaultHorizon = new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10);

  return (
    <>
      <PageHeader title="Theses and forecasts" subtitle="Your views, with conviction history. Forecasts are permanent: revise them, never rewrite them." />
      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          {theses.length === 0 && <Panel><Empty>No theses yet. Write your first on the right.</Empty></Panel>}
          {theses.map((t) => {
            const ev = events.filter((e) => e.thesisId === t.id);
            const cur = ev.at(-1);
            return (
              <Panel
                key={t.id}
                title={<>{t.title} <DemoBadge show={t.isDemo} /></>}
                action={cur && <span className={`text-[12px] font-semibold uppercase ${CONV[cur.conviction]}`}>{cur.conviction} conviction</span>}
              >
                <p className="text-[13px]">{t.statement}</p>
                <div className="mt-3 grid gap-4 text-[12.5px] md:grid-cols-2">
                  <div>
                    <div className="eyebrow mb-1">Assumptions</div>
                    {t.assumptions.length ? <ul className="list-disc pl-4">{t.assumptions.map((a) => <li key={a}>{a}</li>)}</ul> : <span className="text-ink-3">None stated</span>}
                  </div>
                  <div>
                    <div className="eyebrow mb-1">Open questions</div>
                    {t.openQuestions.length ? <ul className="list-disc pl-4">{t.openQuestions.map((a) => <li key={a}>{a}</li>)}</ul> : <span className="text-ink-3">None</span>}
                  </div>
                  <div>
                    <div className="eyebrow mb-1">Milestones</div>
                    {t.milestones.length ? (
                      <ul className="space-y-0.5">
                        {t.milestones.map((m) => (
                          <li key={m.text}>
                            <span className={m.status === "met" ? "text-good" : m.status === "missed" ? "text-bad" : "text-ink-2"}>{m.status === "met" ? "✓" : m.status === "missed" ? "✗" : "○"}</span> {m.text}
                            {m.due && <span className="num text-ink-3"> by {m.due}</span>}
                          </li>
                        ))}
                      </ul>
                    ) : <span className="text-ink-3">None</span>}
                  </div>
                  <div>
                    <div className="eyebrow mb-1">Conviction history</div>
                    <ol className="space-y-0.5">
                      {ev.map((e) => (
                        <li key={e.id}>
                          <DateText date={e.createdAt} /> <span className={`font-semibold ${CONV[e.conviction]}`}>{e.conviction}</span> — {e.reason}
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
                <form action={addConviction} className="mt-3 flex flex-wrap gap-1.5 border-t border-rule pt-3">
                  <input type="hidden" name="thesisId" value={t.id} />
                  <select name="conviction" className={`${inputCls} w-32`} defaultValue={cur?.conviction ?? "medium"}>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="abandoned">Abandoned</option>
                  </select>
                  <input name="reason" required minLength={3} placeholder="What changed your view?" className={`${inputCls} flex-1`} />
                  <Button>Record</Button>
                </form>
              </Panel>
            );
          })}
        </div>
        <div className="space-y-5">
          <Panel title="New thesis">
            <form action={addThesis} className="space-y-2">
              <input name="title" required placeholder="Title" className={inputCls} />
              <textarea name="statement" required rows={3} placeholder="The claim you are making" className={inputCls} />
              <textarea name="assumptions" rows={2} placeholder="Assumptions, one per line" className={inputCls} />
              <textarea name="questions" rows={2} placeholder="Open questions, one per line" className={inputCls} />
              <div className="flex gap-2">
                <select name="opportunityId" className={inputCls} defaultValue="">
                  <option value="">No linked opportunity</option>
                  {opps.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
                </select>
                <select name="conviction" className={`${inputCls} w-32`} defaultValue="medium">
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>
              <Button kind="primary">Create thesis</Button>
            </form>
          </Panel>
          <Panel title={`Pending forecasts (${pending.length})`}>
            {pending.length === 0 ? <Empty>None.</Empty> : (
              <ul className="divide-y divide-rule">
                {pending.map((fs) => (
                  <li key={fs.forecast.id} className="py-2 text-[13px]">
                    {fs.forecast.text} <DemoBadge show={fs.forecast.isDemo} />
                    <div className="text-[11.5px] text-ink-3">
                      by <DateText date={fs.forecast.horizonAt} />
                      {fs.probability != null && <> · <span className="num">{Math.round(fs.probability * 100)}%</span></>} · {fs.events.length - 1} revision(s)
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <details className="mt-3">
              <summary className="cursor-pointer text-[12.5px] font-medium">New forecast</summary>
              <form action={addForecast} className="mt-2 space-y-2">
                <textarea name="text" required minLength={10} rows={2} placeholder="What will happen" className={inputCls} />
                <textarea name="criteria" required minLength={10} rows={2} placeholder="How it resolves" className={inputCls} />
                <input name="horizon" type="date" required defaultValue={defaultHorizon} className={inputCls} />
                <input name="probability" type="number" min={0} max={100} placeholder="Probability % (optional)" className={inputCls} />
                <Button kind="primary">Record forecast</Button>
              </form>
            </details>
          </Panel>
          <Panel title={`Resolved (${resolved.length})`}>
            {resolved.length === 0 ? <Empty>No resolved forecasts. Calibration needs resolved forecasts; see the Retrospective lab.</Empty> : (
              <ul className="space-y-1 text-[13px]">
                {resolved.map((fs) => <li key={fs.forecast.id}>{fs.forecast.text} — <b>{fs.status.replace(/_/g, " ")}</b></li>)}
              </ul>
            )}
          </Panel>
          <p className="text-[11.5px] text-ink-3">
            Resolve or revise a forecast from its opportunity dossier. <Link href="/retro" className="underline">Forecast evaluation</Link> lives in the Retrospective lab.
          </p>
        </div>
      </div>
    </>
  );
}
