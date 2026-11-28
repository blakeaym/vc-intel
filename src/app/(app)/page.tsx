import Link from "next/link";
import { eq } from "drizzle-orm";
import { OpportunityMap } from "@/components/OpportunityMap";
import { Ago, DemoBadge, Empty, PageHeader, Panel } from "@/components/ui";
import { db } from "@/db/client";
import { users, watchlist, opportunities } from "@/db/schema";
import { requireUser } from "@/lib/auth/current";
import { opportunitiesAsOf, showDemo, sinceLastVisit } from "@/lib/queries";
import { priority } from "@/lib/alerts";

export const metadata = { title: "Overview" };

export default async function Overview() {
  const user = await requireUser();
  const demo = await showDemo();
  const [rows, since, watched] = await Promise.all([
    opportunitiesAsOf(new Date(), demo),
    sinceLastVisit(user.lastVisitAt, demo),
    db().select({ w: watchlist, o: opportunities }).from(watchlist).innerJoin(opportunities, eq(opportunities.id, watchlist.targetId)).where(eq(watchlist.ownerId, user.id)),
  ]);
  await db().update(users).set({ lastVisitAt: new Date() }).where(eq(users.id, user.id));

  const v = (r: (typeof rows)[number], k: string) => r.scores[k]?.value ?? null;
  const delta = (r: (typeof rows)[number], k: string) => {
    const a = v(r, k);
    const b = r.prevScores[k];
    return a != null && b != null ? a - b : null;
  };
  // Underappreciated: real progress, little attention. Both must be measured.
  const under = rows
    .filter((r) => v(r, "technical_progress") != null && v(r, "attention") != null)
    .map((r) => ({ r, gap: v(r, "technical_progress")! - v(r, "attention")! }))
    .filter((x) => x.gap > 0.15)
    .sort((a, b) => b.gap - a.gap)
    .slice(0, 4);
  const moving = rows
    .map((r) => ({ r, d: delta(r, "evidence_strength") }))
    .filter((x): x is { r: (typeof rows)[number]; d: number } => x.d != null && Math.abs(x.d) >= 0.03)
    .sort((a, b) => b.d - a.d);
  const untracked = rows.filter((r) => Object.values(r.scores).every((s) => s?.value == null));

  return (
    <>
      <PageHeader
        title="Overview"
        subtitle={
          <>
            Since <span className="num">{since.from.toISOString().slice(0, 16).replace("T", " ")} UTC</span>:{" "}
            <b className="num">{since.newDocuments}</b> new documents from <b className="num">{since.newOrigins}</b> independent origins,{" "}
            <b className="num">{since.alerts.length}</b> alert events.
          </>
        }
      />
      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <Panel title="Opportunity map" eyebrow="Technical progress × commercial readiness" action={<Link href="/map" className="text-[12px] underline underline-offset-2">Open map</Link>}>
          {rows.length ? <OpportunityMap rows={rows} x="technical_progress" y="commercial_readiness" compact /> : <Empty>No opportunities yet.</Empty>}
        </Panel>
        <div className="space-y-5">
          <Panel title="Changes since your last visit">
            {since.alerts.length === 0 ? (
              <Empty>No new alert events.</Empty>
            ) : (
              <ul className="divide-y divide-rule">
                {since.alerts.map((a) => (
                  <li key={a.id} className="py-2">
                    <Link href={`/alerts/${a.id}`} className="text-[13px] font-medium hover:underline">{a.title}</Link> <DemoBadge show={a.isDemo} />
                    <div className="mt-0.5 flex gap-3 text-[11.5px] text-ink-3">
                      <span>{a.category.replace(/_/g, " ")}</span>
                      <span>{a.independentOrigins} origin{a.independentOrigins === 1 ? "" : "s"}</span>
                      <span className="num">priority {priority(a.scores).toFixed(2)}</span>
                      <Ago date={a.updatedAt} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Priority to investigate">
            {watched.length === 0 && untracked.length === 0 ? (
              <Empty>Nothing queued. Watch an opportunity from its dossier.</Empty>
            ) : (
              <ul className="space-y-1.5 text-[13px]">
                {watched.map(({ o }) => (
                  <li key={o.id}>
                    <span className="eyebrow mr-2">Watching</span>
                    <Link href={`/opportunities/${o.slug}`} className="hover:underline">{o.title}</Link> <DemoBadge show={o.isDemo} />
                  </li>
                ))}
                {untracked.map((r) => (
                  <li key={r.id}>
                    <span className="eyebrow mr-2">Needs evidence</span>
                    <Link href={`/opportunities/${r.slug}`} className="hover:underline">{r.title}</Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Panel title="Possibly underappreciated" eyebrow="Technical progress well above attention">
          {under.length === 0 ? (
            <Empty>None yet. Needs both progress and attention to be measured.</Empty>
          ) : (
            <ul className="divide-y divide-rule">
              {under.map(({ r, gap }) => (
                <li key={r.id} className="flex items-baseline justify-between gap-3 py-2">
                  <span>
                    <Link href={`/opportunities/${r.slug}`} className="text-[13px] font-medium hover:underline">{r.title}</Link> <DemoBadge show={r.isDemo} />
                  </span>
                  <span className="num shrink-0 text-[11.5px] text-ink-2">gap +{gap.toFixed(2)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Strengthening and weakening" eyebrow="Change in evidence strength since the previous snapshot">
          {moving.length === 0 ? (
            <Empty>No material changes.</Empty>
          ) : (
            <ul className="divide-y divide-rule">
              {moving.map(({ r, d }) => (
                <li key={r.id} className="flex items-baseline justify-between gap-3 py-2">
                  <span>
                    <Link href={`/opportunities/${r.slug}`} className="text-[13px] font-medium hover:underline">{r.title}</Link> <DemoBadge show={r.isDemo} />
                  </span>
                  <span className={`num shrink-0 text-[12px] ${d > 0 ? "text-good" : "text-bad"}`}>
                    {d > 0 ? "▲" : "▼"} {Math.abs(d).toFixed(2)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
