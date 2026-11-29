import Link from "next/link";
import type { OppRow } from "@/lib/queries";
import { DIMENSIONS } from "@/lib/scoring";
import { SECTOR_VAR } from "./ui";

const label = (k: string) => DIMENSIONS.find((d) => d.key === k)?.label ?? k;

/**
 * Scatter of opportunities on two chosen dimensions. Bubble area = independent origins (not
 * document count, which syndication inflates). A dashed ring shows uncertainty. Opportunities
 * missing either value are listed underneath rather than placed at a guessed position.
 */
export function OpportunityMap({ rows, x, y, compact = false }: { rows: OppRow[]; x: string; y: string; compact?: boolean }) {
  const W = 760;
  const H = compact ? 380 : 500;
  const m = { l: 56, r: 20, t: 16, b: 48 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const placed = rows.filter((r) => r.scores[x]?.value != null && r.scores[y]?.value != null);
  const unplaced = rows.filter((r) => !placed.includes(r));
  const maxO = Math.max(1, ...placed.map((r) => r.origins));
  const R = (o: number) => 5 + 13 * Math.sqrt(o / maxO);
  const X = (v: number) => m.l + v * iw;
  const Y = (v: number) => m.t + (1 - v) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  // Label placement: right of the bubble unless near the right edge; nudge down to avoid overlaps.
  const labels = new Map<string, { x: number; y: number; anchor: "start" | "end"; text: string }>();
  const boxes: { x0: number; x1: number; y: number }[] = [];
  for (const r of [...placed].sort((a, b) => b.scores[y]!.value! - a.scores[y]!.value!)) {
    const cx = X(r.scores[x]!.value!);
    const cy = Y(r.scores[y]!.value!);
    const rad = R(r.origins);
    const text = r.title.length > 38 ? r.title.slice(0, 37) + "…" : r.title;
    const w = text.length * 6.4;
    const right = cx + rad + 6 + w < W - m.r;
    const x0 = right ? cx + rad + 6 : cx - rad - 6 - w;
    let ly = cy + 4;
    while (boxes.some((b) => Math.abs(b.y - ly) < 14 && b.x0 < x0 + w && x0 < b.x1)) ly += 14;
    boxes.push({ x0, x1: x0 + w, y: ly });
    labels.set(r.id, { x: right ? cx + rad + 6 : cx - rad - 6, y: ly, anchor: right ? "start" : "end", text });
  }

  return (
    <figure>
      <div className="-mx-1 overflow-x-auto px-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[560px] max-w-[1000px]" role="img" aria-label={`Opportunities by ${label(x)} and ${label(y)}`}>
        <g>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={X(t)} x2={X(t)} y1={m.t} y2={m.t + ih} stroke="var(--color-rule)" />
              <line x1={m.l} x2={m.l + iw} y1={Y(t)} y2={Y(t)} stroke="var(--color-rule)" />
              <text x={X(t)} y={m.t + ih + 16} textAnchor="middle" fontSize="11" fill="var(--color-ink-3)" className="num">
                {t.toFixed(2)}
              </text>
              <text x={m.l - 8} y={Y(t) + 4} textAnchor="end" fontSize="11" fill="var(--color-ink-3)" className="num">
                {t.toFixed(2)}
              </text>
            </g>
          ))}
          <text x={m.l + iw / 2} y={H - 8} textAnchor="middle" fontSize="12" fill="var(--color-ink-2)" fontWeight="600">
            {label(x)} →
          </text>
          <text transform={`translate(14 ${m.t + ih / 2}) rotate(-90)`} textAnchor="middle" fontSize="12" fill="var(--color-ink-2)" fontWeight="600">
            {label(y)} →
          </text>
        </g>
        {placed.map((r) => {
          const cx = X(r.scores[x]!.value!);
          const cy = Y(r.scores[y]!.value!);
          const rad = R(r.origins);
          const unc = r.scores.uncertainty?.value;
          const color = SECTOR_VAR[r.sectorColor] ?? "var(--color-ink-2)";
          return (
            <Link key={r.id} href={`/opportunities/${r.slug}`}>
              <g className="cursor-pointer">
                <title>{`${r.isDemo ? "[DEMO] " : ""}${r.title}\n${label(x)}: ${r.scores[x]!.value!.toFixed(2)} · ${label(y)}: ${r.scores[y]!.value!.toFixed(2)}\nIndependent origins: ${r.origins}${unc != null ? `\nUncertainty: ${unc.toFixed(2)}` : ""}`}</title>
                {unc != null && <circle cx={cx} cy={cy} r={rad + 4 + unc * 10} fill="none" stroke={color} strokeOpacity={0.45} strokeDasharray="2 3" />}
                <circle cx={cx} cy={cy} r={rad} fill={color} fillOpacity={0.22} stroke={color} strokeWidth={1.5} />
                {!compact && labels.get(r.id) && (
                  <text x={labels.get(r.id)!.x} y={labels.get(r.id)!.y} textAnchor={labels.get(r.id)!.anchor} fontSize="11.5" fill="var(--color-ink)">
                    {labels.get(r.id)!.text}
                  </text>
                )}
              </g>
            </Link>
          );
        })}
      </svg>
      </div>
      <figcaption className="mt-2 text-[11.5px] text-ink-3">
        Bubble area: independent origins of linked evidence (syndicated copies count once). Dashed ring: uncertainty; wider means less certain. Scores are
        uncalibrated hypotheses (methodology score-v0); hover a bubble for values.
        {unplaced.length > 0 && (
          <>
            {" "}
            Not placed, because one axis has not enough evidence:{" "}
            {unplaced.map((r, i) => (
              <span key={r.id}>
                {i > 0 && ", "}
                <Link href={`/opportunities/${r.slug}`} className="underline underline-offset-2">
                  {r.title}
                </Link>
              </span>
            ))}
            .
          </>
        )}
      </figcaption>
    </figure>
  );
}
