import Link from "next/link";
import { notFound } from "next/navigation";
import { eq, or, inArray, and, desc } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { DemoBadge, Empty, ExternalLink, PageHeader, Panel, ScoreBar, Button, inputCls, Ago } from "@/components/ui";
import { requireUser } from "@/lib/auth/current";
import { addNote, toggleWatch } from "../../actions";

const REL: Record<string, string> = {
  coauthored: "Coauthored with",
  affiliated_with: "Affiliated with",
  founded: "Founded",
  maintains: "Maintains",
  employed_by: "Employed by",
  invested_in: "Invested in",
  works_on_topic: "Works on the same topic as",
};

export default async function Profile({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const d = db();
  const [e] = await d.select().from(s.entities).where(eq(s.entities.id, id));
  if (!e) notFound();
  const es = await d.select().from(s.edges).where(or(eq(s.edges.srcEntityId, id), eq(s.edges.dstEntityId, id)));
  const otherIds = [...new Set(es.map((x) => (x.srcEntityId === id ? x.dstEntityId : x.srcEntityId)))];
  const others = otherIds.length ? await d.select().from(s.entities).where(inArray(s.entities.id, otherIds)) : [];
  const provDocIds = es.map((x) => x.provenanceDocumentId).filter((x): x is string => !!x);
  const provDocs = provDocIds.length ? await d.select().from(s.documents).where(inArray(s.documents.id, provDocIds)) : [];
  const opps = await d
    .select({ o: s.opportunities, r: s.opportunityEntities })
    .from(s.opportunityEntities)
    .innerJoin(s.opportunities, eq(s.opportunities.id, s.opportunityEntities.opportunityId))
    .where(eq(s.opportunityEntities.entityId, id));
  const mentions = await d
    .select({ m: s.entityMentions, doc: s.documents })
    .from(s.entityMentions)
    .innerJoin(s.documents, eq(s.documents.id, s.entityMentions.documentId))
    .where(eq(s.entityMentions.entityId, id))
    .orderBy(desc(s.documents.publishedAt))
    .limit(30);
  const notes = await d.select().from(s.notes).where(and(eq(s.notes.targetType, "entity"), eq(s.notes.targetId, id)));
  const watched = await d.select().from(s.watchlist).where(and(eq(s.watchlist.ownerId, user.id), eq(s.watchlist.targetId, id)));
  const prof = e.profile as Record<string, unknown>;
  const facets = ["scientific", "engineering", "community", "commercial"].filter((k) => typeof prof[k] === "number");

  // Small radial graph: this entity in the centre, direct relationships around it.
  const W = 520, H = 300, cx = W / 2, cy = H / 2, R = 115;
  const nodes = others.map((o, i) => {
    const a = (2 * Math.PI * i) / Math.max(1, others.length) - Math.PI / 2;
    return { o, x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) };
  });

  return (
    <>
      <PageHeader title={e.name} subtitle={e.summary ?? undefined}>
        <div className="flex items-center gap-2">
          <DemoBadge show={e.isDemo} />
          <form action={toggleWatch}>
            <input type="hidden" name="targetType" value="entity" />
            <input type="hidden" name="targetId" value={e.id} />
            <Button kind={watched.length ? "default" : "primary"}>{watched.length ? "Watching ✓" : "Watch"}</Button>
          </form>
        </div>
      </PageHeader>
      <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
        <div className="space-y-5">
          <Panel title="Relationships" eyebrow="Direct only; each with type and source">
            {nodes.length === 0 ? (
              <Empty>No relationships recorded.</Empty>
            ) : (
              <>
                <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[560px]" role="img" aria-label={`Relationships of ${e.name}`}>
                  {nodes.map(({ o, x, y }) => {
                    const edge = es.find((q) => q.srcEntityId === o.id || q.dstEntityId === o.id)!;
                    const weak = edge.relType === "works_on_topic";
                    return <line key={o.id} x1={cx} y1={cy} x2={x} y2={y} stroke="var(--color-ink-3)" strokeDasharray={weak ? "3 4" : undefined} strokeOpacity={0.3 + 0.7 * edge.confidence} />;
                  })}
                  <circle cx={cx} cy={cy} r={9} fill="var(--color-ink)" />
                  <text x={cx} y={cy + 24} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--color-ink)">{e.name}</text>
                  {nodes.map(({ o, x, y }) => (
                    <a key={o.id} href={`/explore/${o.id}`}>
                      <circle cx={x} cy={y} r={6} fill="var(--color-panel)" stroke="var(--color-ink-2)" strokeWidth={1.5} />
                      <text x={x} y={y - 11} textAnchor="middle" fontSize="11.5" fill="var(--color-ink-2)">{o.name}</text>
                    </a>
                  ))}
                </svg>
                <p className="text-[11.5px] text-ink-3">Dashed lines: topic overlap only. Line strength: relationship confidence.</p>
              </>
            )}
            <ul className="mt-3 divide-y divide-rule">
              {es.map((x) => {
                const other = others.find((o) => o.id === (x.srcEntityId === id ? x.dstEntityId : x.srcEntityId));
                const doc = provDocs.find((p) => p.id === x.provenanceDocumentId);
                return (
                  <li key={x.id} className="py-2 text-[13px]">
                    {REL[x.relType] ?? x.relType} <Link href={`/explore/${other?.id}`} className="font-medium hover:underline">{other?.name}</Link>{" "}
                    <span className="num text-[11px] text-ink-3">confidence {x.confidence.toFixed(2)}</span>
                    <div className="text-[11.5px] text-ink-3">
                      Source: {doc ? <ExternalLink href={doc.canonicalUrl}>{doc.title}</ExternalLink> : x.provenanceNote ?? "none recorded"}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Panel>
          <Panel title="Contributions and mentions">
            {mentions.length === 0 ? (
              <Empty>No linked documents yet.</Empty>
            ) : (
              <ul className="divide-y divide-rule">
                {mentions.map(({ m, doc }) => (
                  <li key={m.id} className="py-2 text-[13px]">
                    <ExternalLink href={doc.canonicalUrl}>{doc.title}</ExternalLink>
                    <div className="text-[11.5px] text-ink-3">
                      as “{m.surfaceForm}” · identity match {m.matchConfidence.toFixed(2)} by {m.matchMethod.replace("_", " ")}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        <div className="space-y-5">
          {e.whyAttention && (
            <Panel title="Why this deserves attention">
              <p className="text-[13px]">{e.whyAttention}</p>
            </Panel>
          )}
          {facets.length > 0 && (
            <Panel title="Kinds of contribution" eyebrow="Kept separate on purpose">
              <div className="space-y-1.5">
                {facets.map((k) => (
                  <ScoreBar key={k} label={k[0]!.toUpperCase() + k.slice(1)} value={prof[k] as number} />
                ))}
              </div>
            </Panel>
          )}
          <Panel title="Connected opportunities">
            {opps.length === 0 ? <Empty>None.</Empty> : (
              <ul className="space-y-1 text-[13px]">
                {opps.map(({ o, r }) => (
                  <li key={o.id}>
                    <Link href={`/opportunities/${o.slug}`} className="hover:underline">{o.title}</Link> <span className="text-[11.5px] text-ink-3">as {r.role}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Notes" eyebrow="Private">
            <form action={addNote} className="space-y-2">
              <input type="hidden" name="targetType" value="entity" />
              <input type="hidden" name="targetId" value={e.id} />
              <textarea name="body" required rows={2} className={inputCls} placeholder="Add a note" />
              <Button>Save note</Button>
            </form>
            <ul className="mt-2 space-y-1">
              {notes.map((n) => (
                <li key={n.id} className="text-[13px]">{n.body} <Ago date={n.createdAt} /></li>
              ))}
            </ul>
          </Panel>
          <p className="text-[11.5px] text-ink-3">Profiles never infer private intentions. Labels such as “future founder” require public evidence.</p>
        </div>
      </div>
    </>
  );
}
