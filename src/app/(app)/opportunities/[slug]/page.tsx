import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { requireUser } from "@/lib/auth/current";
import { DIMENSIONS } from "@/lib/scoring";
import { opportunityEvidenceAt, scoresAt, independentOriginsAt } from "@/lib/timecut";
import { forecastState } from "@/lib/forecasts";
import { EvidenceTimeline } from "@/components/EvidenceTimeline";
import { Ago, Button, ClaimLabel, DateText, DemoBadge, Empty, ExternalLink, Panel, ScoreBar, Stance, inputCls } from "@/components/ui";
import { addForecast, addForecastRevision, addNote, toggleWatch } from "../../actions";

export default async function Dossier({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser();
  const { slug } = await params;
  const d = db();
  const [row] = await d
    .select({ o: s.opportunities, t: s.themes, sec: s.sectors })
    .from(s.opportunities)
    .innerJoin(s.themes, eq(s.themes.id, s.opportunities.themeId))
    .innerJoin(s.sectors, eq(s.sectors.id, s.themes.sectorId))
    .where(eq(s.opportunities.slug, slug));
  if (!row) notFound();
  const { o, t, sec } = row;
  const now = new Date(Date.now() + 1000);

  const [evidence, scores, origins, candidates, people, concepts, fcs, notes, watched] = await Promise.all([
    opportunityEvidenceAt(d, o.id, now),
    scoresAt(d, o.id, now),
    independentOriginsAt(d, o.id, now),
    d
      .select({ doc: s.documents, link: s.opportunityDocuments, src: s.sources })
      .from(s.opportunityDocuments)
      .innerJoin(s.documents, eq(s.documents.id, s.opportunityDocuments.documentId))
      .innerJoin(s.sources, eq(s.sources.id, s.documents.sourceId))
      .where(eq(s.opportunityDocuments.opportunityId, o.id))
      .orderBy(desc(s.documents.firstSeenAt))
      .limit(40),
    d
      .select({ e: s.entities, r: s.opportunityEntities })
      .from(s.opportunityEntities)
      .innerJoin(s.entities, eq(s.entities.id, s.opportunityEntities.entityId))
      .where(eq(s.opportunityEntities.opportunityId, o.id)),
    d.select().from(s.companyConcepts).where(eq(s.companyConcepts.opportunityId, o.id)),
    d.select().from(s.forecasts).where(eq(s.forecasts.opportunityId, o.id)).orderBy(desc(s.forecasts.createdAt)),
    d.select().from(s.notes).where(and(eq(s.notes.targetType, "opportunity"), eq(s.notes.targetId, o.id))).orderBy(desc(s.notes.createdAt)),
    d.select().from(s.watchlist).where(and(eq(s.watchlist.ownerId, user.id), eq(s.watchlist.targetType, "opportunity"), eq(s.watchlist.targetId, o.id))),
  ]);
  const docIds = evidence.map((e) => e.documentId).filter((x): x is string => !!x);
  const evDocs = docIds.length ? await d.select().from(s.documents).where(inArray(s.documents.id, docIds)) : [];
  const docById = new Map(evDocs.map((x) => [x.id, x]));
  const forecastStates = await Promise.all(fcs.map((f) => forecastState(d, f.id)));
  const support = evidence.filter((e) => e.stance === "supports").sort((a, b) => (a.label === "observed_fact" ? -1 : 1) - (b.label === "observed_fact" ? -1 : 1));
  const contra = evidence.filter((e) => e.stance === "contradicts");
  const chain = o.chain;
  const dz = o.dossier;
  const defaultHorizon = new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10);

  const Claim = ({ e }: { e: (typeof evidence)[number] }) => {
    const doc = e.documentId ? docById.get(e.documentId) : undefined;
    return (
      <li id={`claim-${e.claimId}`} className="py-2.5">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <ClaimLabel label={e.label} />
          <Stance stance={e.stance} />
          {doc?.isDemo && <DemoBadge />}
        </div>
        <p className="text-[13px]">{e.text}</p>
        {doc && (
          <p className="mt-1 text-[11.5px] text-ink-3">
            <ExternalLink href={doc.canonicalUrl}>{doc.title}</ExternalLink> · published <DateText date={doc.publishedAt} /> · first seen <DateText date={doc.firstSeenAt} />
            {doc.retractedAt && <span className="ml-1 font-semibold text-bad">RETRACTED</span>}
          </p>
        )}
      </li>
    );
  };

  return (
    <article>
      <header className="mb-5 border-b border-rule pb-4">
        <div className="eyebrow">
          {sec.name} → {t.name}
        </div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="mt-1 max-w-3xl text-[26px] leading-tight">
            {o.title} <DemoBadge show={o.isDemo} />
          </h1>
          <form action={toggleWatch}>
            <input type="hidden" name="targetType" value="opportunity" />
            <input type="hidden" name="targetId" value={o.id} />
            <Button kind={watched.length ? "default" : "primary"}>{watched.length ? "Watching ✓" : "Watch"}</Button>
          </form>
        </div>
        <p className="mt-2 max-w-3xl text-[14px] text-ink-2">{o.summary}</p>
        <p className="mt-2 text-[11.5px] text-ink-3">
          Last substantive update <Ago date={o.lastSubstantiveUpdateAt} /> · <span className="num">{candidates.length}</span> linked documents from{" "}
          <span className="num">{origins}</span> independent origins · <span className="num">{evidence.length}</span> extracted claims
        </p>
      </header>

      <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-5">
          {chain && (
            <Panel title="Reasoning chain" eyebrow="From observed change to what would prove it wrong">
              <ol className="space-y-2.5 text-[13px]">
                {(
                  [
                    ["Observed change", chain.observedChange],
                    ["Enabled capability", chain.enabledCapability],
                    ["Customer value", chain.customerValue],
                    ["Adoption conditions", chain.adoptionConditions],
                    ["Possible companies", chain.possibleCompanies],
                    ["Would support", chain.wouldSupport],
                    ["Would refute", chain.wouldRefute],
                  ] as const
                ).map(([k, v], i) => (
                  <li key={k} className="grid grid-cols-[150px_1fr] gap-3">
                    <span className="text-[12px] font-semibold text-ink-2">
                      <span className="num mr-1 text-ink-3">{i + 1}.</span>
                      {k}
                    </span>
                    <span>{v}</span>
                  </li>
                ))}
              </ol>
            </Panel>
          )}

          <Panel title="Evidence timeline">
            {evidence.length ? (
              <EvidenceTimeline
                points={evidence.map((e) => ({ id: e.claimId, date: e.firstSeenAt ?? e.claimCreatedAt, stance: e.stance, label: e.label, text: e.text }))}
              />
            ) : (
              <Empty>
                No extracted claims yet. Linked documents are listed below as candidates; claims are created by model extraction (currently off) or by you.
              </Empty>
            )}
          </Panel>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Strongest supporting evidence">
              {support.length ? <ul className="divide-y divide-rule">{support.slice(0, 5).map((e) => <Claim key={e.claimId} e={e} />)}</ul> : <Empty>None yet.</Empty>}
            </Panel>
            <Panel title="Strongest contrary evidence">
              {contra.length ? <ul className="divide-y divide-rule">{contra.slice(0, 5).map((e) => <Claim key={e.claimId} e={e} />)}</ul> : <Empty>None found yet. Absence of contrary evidence is not support.</Empty>}
            </Panel>
          </div>

          <Panel title="Candidate documents" eyebrow="Retrieved by watch queries; not yet read for claims">
            {candidates.length === 0 ? (
              <Empty>No documents linked. Run a refresh from Data and operations once sources are reachable.</Empty>
            ) : (
              <ul className="divide-y divide-rule">
                {candidates.map(({ doc, link, src }) => (
                  <li key={doc.id} className="py-2">
                    <div className="text-[13px]">
                      <ExternalLink href={doc.canonicalUrl}>{doc.title}</ExternalLink> {doc.isDemo && <DemoBadge />}
                      {doc.retractedAt && <span className="ml-1 text-[11px] font-semibold text-bad">RETRACTED</span>}
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11.5px] text-ink-3">
                      <span>{src.name}</span>
                      <span>{doc.docType}</span>
                      <span>published <DateText date={doc.publishedAt} /></span>
                      <span>first seen <DateText date={doc.firstSeenAt} /></span>
                      <span>via {link.method}</span>
                      <span>extraction: {doc.extractionStatus.replace("_", " ")}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {concepts.length > 0 && (
            <Panel title="Generated company concepts" eyebrow="Hypotheses, not real companies">
              {concepts.map((c) => (
                <div key={c.id} className="rounded-md border border-dashed border-rule-2 p-3">
                  <h3 className="text-[14px]">
                    {c.name} <DemoBadge show={c.isDemo} />
                  </h3>
                  <dl className="mt-2 grid grid-cols-[140px_1fr] gap-x-3 gap-y-1 text-[12.5px]">
                    {Object.entries(c.body).map(([k, v]) => (
                      <div key={k} className="contents">
                        <dt className="text-ink-3">{k.replace(/([A-Z])/g, " $1").toLowerCase()}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
            </Panel>
          )}
        </div>

        <div className="space-y-5">
          <Panel title="Dimensions" eyebrow="Uncalibrated, inputs on hover">
            <div className="space-y-1.5">
              {DIMENSIONS.map((dim) => {
                const sc = scores.get(dim.key);
                return (
                  <ScoreBar
                    key={dim.key}
                    label={dim.label}
                    value={sc?.value}
                    title={sc ? `Computed ${sc.computedAt.toISOString().slice(0, 10)}\n${JSON.stringify(sc.inputs, null, 1)}` : `No snapshot. Needs ${dim.needs}.`}
                  />
                );
              })}
            </div>
            <p className="mt-3 text-[11.5px] text-ink-3">These are separate judgments. There is no combined score. Company quality, price and your access are judged per company, not here.</p>
          </Panel>

          <Panel title="People and companies">
            {people.length === 0 ? (
              <Empty>None linked yet.</Empty>
            ) : (
              <ul className="space-y-1.5 text-[13px]">
                {people.map(({ e, r }) => (
                  <li key={e.id + r.role}>
                    <Link href={`/explore/${e.id}`} className="hover:underline">{e.name}</Link> <span className="text-[11.5px] text-ink-3">{r.role}</span> <DemoBadge show={e.isDemo} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Forecasts" eyebrow="Immutable ledger">
            {forecastStates.length === 0 && <Empty>No forecasts yet.</Empty>}
            <ul className="space-y-3">
              {forecastStates.map((fs) => (
                <li key={fs.forecast.id} className="rounded-md border border-rule p-2.5">
                  <p className="text-[13px]">
                    {fs.forecast.text} <DemoBadge show={fs.forecast.isDemo} />
                  </p>
                  <p className="mt-1 text-[11.5px] text-ink-3">
                    Resolves by <DateText date={fs.forecast.horizonAt} /> · {fs.status.replace(/_/g, " ")}
                    {fs.probability != null && <> · now <span className="num">{Math.round(fs.probability * 100)}%</span></>}
                  </p>
                  <details className="mt-1.5 text-[12px]">
                    <summary className="cursor-pointer text-ink-2">History and criteria</summary>
                    <p className="mt-1 text-ink-2">Criteria: {fs.forecast.resolutionCriteria}</p>
                    <ol className="mt-1 space-y-0.5">
                      {fs.events.map((e) => (
                        <li key={e.id} className="text-ink-2">
                          <DateText date={e.createdAt} /> {e.kind}
                          {e.probability != null && <span className="num"> → {Math.round(e.probability * 100)}%</span>}: {e.reason}
                        </li>
                      ))}
                    </ol>
                    {fs.status === "pending" && (
                      <form action={addForecastRevision} className="mt-2 flex gap-1.5">
                        <input type="hidden" name="forecastId" value={fs.forecast.id} />
                        <input name="probability" type="number" min={0} max={100} placeholder="%" className={`${inputCls} w-16`} />
                        <input name="reason" required placeholder="Reason for revision" className={inputCls} />
                        <Button>Revise</Button>
                      </form>
                    )}
                  </details>
                </li>
              ))}
            </ul>
            <details className="mt-3">
              <summary className="cursor-pointer text-[12.5px] font-medium">New forecast</summary>
              <form action={addForecast} className="mt-2 space-y-2">
                <input type="hidden" name="opportunityId" value={o.id} />
                {evidence.slice(0, 50).map((e) => (
                  <input key={e.claimId} type="hidden" name="claimId" value={e.claimId} />
                ))}
                <textarea name="text" required minLength={10} rows={2} placeholder="What will happen" className={inputCls} />
                <textarea name="criteria" required minLength={10} rows={2} placeholder="How it resolves (observable, specific)" className={inputCls} />
                <div className="flex gap-2">
                  <label className="flex-1 text-[11px] text-ink-3">
                    By
                    <input name="horizon" type="date" required defaultValue={defaultHorizon} className={inputCls} />
                  </label>
                  <label className="w-28 text-[11px] text-ink-3">
                    Probability %
                    <input name="probability" type="number" min={0} max={100} placeholder="optional" className={inputCls} />
                  </label>
                </div>
                <p className="text-[11px] text-ink-3">Saved permanently with the evidence currently linked. You can revise it later, but not edit it.</p>
                <Button kind="primary">Record forecast</Button>
              </form>
            </details>
          </Panel>

          <Panel title="Notes" eyebrow="Private">
            <form action={addNote} className="space-y-2">
              <input type="hidden" name="targetType" value="opportunity" />
              <input type="hidden" name="targetId" value={o.id} />
              <textarea name="body" required rows={2} placeholder="Add a note" className={inputCls} />
              <Button>Save note</Button>
            </form>
            <ul className="mt-3 space-y-2">
              {notes.map((n) => (
                <li key={n.id} className="text-[13px] whitespace-pre-wrap">
                  {n.body} <Ago date={n.createdAt} />
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title="Coverage limitations">
            <p className="text-[12.5px] text-ink-2">{dz.coverageLimitations ?? "Not stated."}</p>
          </Panel>
        </div>
      </div>
    </article>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [o] = await db().select({ title: s.opportunities.title }).from(s.opportunities).where(eq(s.opportunities.slug, slug));
  return { title: o?.title ?? "Opportunity" };
}

