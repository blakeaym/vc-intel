import Link from "next/link";
import { and, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { entities, edges } from "@/db/schema";
import { DemoBadge, Empty, PageHeader, Panel, inputCls } from "@/components/ui";
import { showDemo } from "@/lib/queries";

export const metadata = { title: "People and companies" };

export default async function Explore({ searchParams }: { searchParams: Promise<{ q?: string; kind?: string }> }) {
  const { q = "", kind = "" } = await searchParams;
  const demo = await showDemo();
  const term = q.slice(0, 100);
  const rows = await db()
    .select({ e: entities, links: sql<number>`(select count(*)::int from ${edges} where ${edges.srcEntityId} = ${entities.id} or ${edges.dstEntityId} = ${entities.id})` })
    .from(entities)
    .where(
      and(
        demo ? undefined : eq(entities.isDemo, false),
        kind ? eq(entities.kind, kind) : undefined,
        term ? or(ilike(entities.name, `%${term}%`), ilike(entities.summary, `%${term}%`)) : undefined,
      ),
    )
    .orderBy(entities.name)
    .limit(200);

  return (
    <>
      <PageHeader title="People and companies" subtitle="Evidence-linked profiles. Every relationship has a type and a source; sharing a topic is not the same as working together." />
      <form className="mb-4 flex flex-wrap gap-2" method="get">
        <input name="q" defaultValue={q} placeholder="Search names" className={`${inputCls} max-w-xs`} />
        <select name="kind" defaultValue={kind} className={`${inputCls} w-40`}>
          <option value="">All kinds</option>
          <option value="person">People</option>
          <option value="lab">Labs</option>
          <option value="company">Companies</option>
          <option value="organization">Organizations</option>
        </select>
        <button className="h-[34px] rounded-md bg-ink px-4 text-[13px] text-paper">Search</button>
      </form>
      <Panel>
        {rows.length === 0 ? (
          <Empty>No profiles yet. Profiles are created from extracted author and organization mentions, with an identity-match confidence for each.</Empty>
        ) : (
          <ul className="divide-y divide-rule">
            {rows.map(({ e, links }) => (
              <li key={e.id} className="flex items-baseline justify-between gap-3 py-2">
                <div>
                  <Link href={`/explore/${e.id}`} className="text-[13.5px] font-medium hover:underline">{e.name}</Link> <DemoBadge show={e.isDemo} />
                  {e.summary && <p className="text-[12px] text-ink-2">{e.summary}</p>}
                </div>
                <span className="shrink-0 text-[11.5px] text-ink-3">
                  {e.kind} · <span className="num">{links}</span> relationships
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
