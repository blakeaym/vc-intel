import Link from "next/link";
import { OpportunityMap } from "@/components/OpportunityMap";
import { TimeSlider } from "@/components/TimeSlider";
import { DemoBadge, Empty, PageHeader, Panel, SECTOR_VAR, inputCls } from "@/components/ui";
import { opportunitiesAsOf, showDemo, snapshotDates } from "@/lib/queries";
import { DIMENSIONS } from "@/lib/scoring";
import { db } from "@/db/client";
import { sectors } from "@/db/schema";

export const metadata = { title: "Opportunity map" };

const DIM_KEYS = new Set<string>(DIMENSIONS.map((d) => d.key));

export default async function MapPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const x = DIM_KEYS.has(sp.x ?? "") ? sp.x! : "technical_progress";
  const y = DIM_KEYS.has(sp.y ?? "") ? sp.y! : "commercial_readiness";
  const asOfStr = sp.asOf && /^\d{4}-\d{2}-\d{2}$/.test(sp.asOf) ? sp.asOf : null;
  const asOf = asOfStr ? new Date(asOfStr + "T23:59:59Z") : new Date();
  const demo = await showDemo();
  const [all, dates, secs] = await Promise.all([opportunitiesAsOf(asOf, demo), snapshotDates(demo), db().select().from(sectors).orderBy(sectors.sortOrder)]);
  const q = (sp.q ?? "").toLowerCase().slice(0, 100);
  const rows = all.filter((r) => (!sp.sector || r.sectorSlug === sp.sector) && (!q || r.title.toLowerCase().includes(q) || r.summary.toLowerCase().includes(q)));
  const dateStrs = dates.map((d) => d.toISOString().slice(0, 10));

  return (
    <>
      <PageHeader
        title="Opportunity map"
        subtitle="Choose any two dimensions. Attention and progress are separate axes on purpose: a crowded topic is not necessarily an advancing one."
      />
      <form className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-[1fr_1fr_1fr_1.4fr_auto]" method="get">
        <label className="text-[11px] text-ink-3">
          Horizontal
          <select name="x" defaultValue={x} className={inputCls}>
            {DIMENSIONS.map((d) => (
              <option key={d.key} value={d.key}>{d.label}</option>
            ))}
          </select>
        </label>
        <label className="text-[11px] text-ink-3">
          Vertical
          <select name="y" defaultValue={y} className={inputCls}>
            {DIMENSIONS.map((d) => (
              <option key={d.key} value={d.key}>{d.label}</option>
            ))}
          </select>
        </label>
        <label className="text-[11px] text-ink-3">
          Sector
          <select name="sector" defaultValue={sp.sector ?? ""} className={inputCls}>
            <option value="">All sectors</option>
            {secs.map((s) => (
              <option key={s.slug} value={s.slug}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="text-[11px] text-ink-3">
          Search
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Title or summary" className={inputCls} />
        </label>
        {asOfStr && <input type="hidden" name="asOf" value={asOfStr} />}
        <button className="col-span-2 h-[34px] self-end rounded-md bg-ink px-4 text-[13px] text-paper md:col-span-1">Apply</button>
      </form>

      <Panel
        title={`${rows.length} opportunit${rows.length === 1 ? "y" : "ies"}`}
        action={<TimeSlider dates={dateStrs} current={asOfStr} />}
      >
        {rows.length === 0 ? <Empty>No opportunities match. Clear the filters, or show demo data.</Empty> : <OpportunityMap rows={rows} x={x} y={y} />}
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-ink-2">
          {secs.map((s) => (
            <span key={s.slug} className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: SECTOR_VAR[s.color] }} />
              {s.name}
            </span>
          ))}
        </div>
      </Panel>

      <Panel title="All opportunities" className="mt-5">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[12.5px]">
            <thead className="text-left text-[11px] text-ink-3">
              <tr className="border-b border-rule">
                <th className="py-1.5 font-semibold">Opportunity</th>
                <th className="font-semibold">Sector</th>
                {DIMENSIONS.slice(0, 7).map((d) => (
                  <th key={d.key} className="px-1 text-right font-semibold" title={d.label}>
                    {d.label.split(" ")[0]}
                  </th>
                ))}
                <th className="px-1 text-right font-semibold">Origins</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-rule/60 align-top">
                  <td className="py-1.5 pr-3">
                    <Link href={`/opportunities/${r.slug}`} className="font-medium hover:underline">{r.title}</Link> <DemoBadge show={r.isDemo} />
                  </td>
                  <td className="pr-2 text-ink-2">{r.sectorName}</td>
                  {DIMENSIONS.slice(0, 7).map((d) => (
                    <td key={d.key} className="num px-1 text-right" title={JSON.stringify(r.scores[d.key]?.inputs ?? { reason: "no snapshot" })}>
                      {r.scores[d.key]?.value == null ? <span className="text-ink-3">–</span> : r.scores[d.key]!.value!.toFixed(2)}
                    </td>
                  ))}
                  <td className="num px-1 text-right">{r.origins}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11.5px] text-ink-3">– means not enough evidence for that dimension. Hover a value to see its inputs.</p>
      </Panel>
    </>
  );
}
