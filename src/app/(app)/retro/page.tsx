import { desc, sql } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { brier, forecastState } from "@/lib/forecasts";
import { showDemo } from "@/lib/queries";
import { DateText, DemoBadge, Empty, PageHeader, Panel } from "@/components/ui";

export const metadata = { title: "Retrospective lab" };

const MISS: Record<string, string> = {
  missing_source: "Missing source coverage",
  extraction_failure: "Extraction failure",
  entity_resolution_failure: "Entity-resolution failure",
  topic_discovery_failure: "Topic discovery failure",
  ranking_failure: "Ranking failure",
  commercial_reasoning_failure: "Commercial reasoning failure",
  timing_error: "Timing error",
  dependency_error: "Incorrect dependency assumptions",
  prestige_overreliance: "Overreliance on prestige, funding or media",
  not_public: "Evidence genuinely unavailable publicly",
  not_acted_on: "Surfaced but not acted upon",
  unresolved: "Outcome still unresolved",
};

export default async function Retro() {
  const demo = await showDemo();
  const d = db();
  const cases = (await d.select().from(s.retroCases).orderBy(desc(s.retroCases.createdAt))).filter((c) => demo || !c.isDemo);
  const changes = (await d.select().from(s.methodologyChanges).orderBy(desc(s.methodologyChanges.createdAt))).filter((c) => demo || !c.isDemo);
  const versions = await d.select().from(s.pipelineVersions).orderBy(s.pipelineVersions.stage);
  const fcs = (await d.select().from(s.forecasts)).filter((f) => demo || !f.isDemo);
  const states = await Promise.all(fcs.map((f) => forecastState(d, f.id)));
  const scored = states
    .filter((x) => (x.status === "resolved_yes" || x.status === "resolved_no") && x.probability != null)
    .map((x) => ({ p: x.probability!, outcome: x.status === "resolved_yes" }));
  const b = brier(scored);
  const [fb] = await d
    .select({
      total: sql<number>`count(*)::int`,
      useful: sql<number>`count(*) filter (where verdict = 'useful')::int`,
      noisy: sql<number>`count(*) filter (where verdict in ('too_noisy','wrong'))::int`,
      knew: sql<number>`count(*) filter (where verdict = 'already_knew')::int`,
    })
    .from(s.notificationFeedback);
  const byStatus = states.reduce<Record<string, number>>((a, x) => ((a[x.status] = (a[x.status] ?? 0) + 1), a), {});

  return (
    <>
      <PageHeader
        title="Retrospective lab"
        subtitle="What we missed, what we overestimated, why, and what we changed. Historical reconstructions and live performance are kept apart: the system never claims a prediction it did not make at the time."
      />
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Live performance" eyebrow="What this system actually recorded">
          <dl className="grid grid-cols-2 gap-3 text-[13px] md:grid-cols-4">
            <div><dt className="eyebrow">Forecasts</dt><dd className="num text-[20px]">{states.length}</dd></div>
            <div><dt className="eyebrow">Pending</dt><dd className="num text-[20px]">{byStatus.pending ?? 0}</dd></div>
            <div><dt className="eyebrow">Resolved yes/no</dt><dd className="num text-[20px]">{scored.length}</dd></div>
            <div>
              <dt className="eyebrow">Brier score</dt>
              <dd className="num text-[20px]">{b == null ? "–" : b.toFixed(3)}</dd>
            </div>
          </dl>
          <p className="mt-2 text-[11.5px] text-ink-3">
            {scored.length < 20
              ? `Calibration is not meaningful yet: ${scored.length} resolved forecast(s) with probabilities. It needs at least 20, across sectors.`
              : "Lower is better; 0.25 is what always saying 50% scores."}
          </p>
          <div className="mt-4 border-t border-rule pt-3 text-[13px]">
            <div className="eyebrow mb-1">Alert feedback</div>
            {fb && fb.total > 0 ? (
              <p>
                <span className="num">{fb.total}</span> responses: <span className="num">{fb.useful}</span> useful, <span className="num">{fb.knew}</span> already knew,{" "}
                <span className="num">{fb.noisy}</span> noisy or wrong.
              </p>
            ) : (
              <Empty>No feedback yet.</Empty>
            )}
          </div>
        </Panel>

        <Panel title="Methodology changes" eyebrow="Proposed, evaluated, approved by you">
          {changes.length === 0 ? (
            <Empty>No proposals. Changes are proposed from miss analysis and must pass held-out periods before you approve them.</Empty>
          ) : (
            <ul className="divide-y divide-rule">
              {changes.map((c) => (
                <li key={c.id} className="py-2">
                  <div className="text-[13px] font-medium">{c.title} <DemoBadge show={c.isDemo} /></div>
                  <p className="text-[12px] text-ink-2">{c.rationale}</p>
                  <div className="text-[11.5px] text-ink-3">Status: {c.status} · evaluation: {JSON.stringify(c.evaluation ?? {})}</div>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 border-t border-rule pt-3">
            <div className="eyebrow mb-1">Active methodology versions</div>
            <table className="w-full text-[12px]">
              <tbody>
                {versions.map((v) => (
                  <tr key={v.id} className="border-b border-rule/60">
                    <td className="py-1 text-ink-3">{v.stage}</td>
                    <td className="font-medium">{v.name}</td>
                    <td className="text-ink-2">{v.provider}{v.model ? ` · ${v.model}` : ""}</td>
                    <td className="text-right text-ink-3">{v.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      <Panel title="Historical case studies" eyebrow="Reconstruction with strict time cutoffs" className="mt-5">
        {cases.length === 0 ? (
          <Empty>No cases yet. The first carefully defined case is Milestone 5.</Empty>
        ) : (
          <div className="space-y-4">
            {cases.map((c) => (
              <article key={c.id} className="rounded-md border border-rule p-3">
                <h3 className="text-[15px]">{c.title} <DemoBadge show={c.isDemo} /></h3>
                <p className="mt-1 text-[12.5px]"><b>Outcome definition:</b> {c.outcomeDefinition}</p>
                <p className="mt-1 rounded-sm bg-demo-soft px-2 py-1 text-[12px] text-demo">Leakage warning: {c.contaminationRisk}</p>
                <ol className="mt-2 space-y-1 text-[12.5px]">
                  {c.findings.map((f) => (
                    <li key={f.cutoff} className="grid grid-cols-[96px_1fr] gap-2">
                      <span className="num text-ink-3">{f.cutoff}</span>
                      <span>
                        {f.evidence}. <i>{f.conclusion}</i>
                      </span>
                    </li>
                  ))}
                </ol>
                {c.missClass && <p className="mt-2 text-[12px]">Miss class: <b>{MISS[c.missClass] ?? c.missClass}</b></p>}
                <p className="mt-1 text-[11.5px] text-ink-3">Mode: {c.mode.replace(/_/g, " ")} · cutoffs {c.cutoffs.join(", ")} · created <DateText date={c.createdAt} /></p>
              </article>
            ))}
          </div>
        )}
        <div className="mt-4 border-t border-rule pt-3 text-[12px] text-ink-2">
          <div className="eyebrow mb-1">Baselines every case is compared against</div>
          Publication growth · citation growth adjusted for age · repository activity · funding announcements · basic keyword alerts · random selection from the same eligible population.
        </div>
      </Panel>
    </>
  );
}

