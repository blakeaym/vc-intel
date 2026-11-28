/**
 * Evidence on a time axis by when the system first saw it. Rows split supporting, contrary and
 * context evidence; shape encodes the claim label. Only real points are drawn: no fitted curves.
 */
type Pt = { id: string; date: Date; stance: string; label: string; text: string };

const SHAPES: Record<string, string> = {
  observed_fact: "circle",
  source_claim: "square",
  interpretation: "diamond",
  forecast: "triangle",
  user_judgment: "circle",
};

export function EvidenceTimeline({ points }: { points: Pt[] }) {
  if (points.length === 0) return null;
  const W = 760;
  const rows = ["supports", "contradicts", "context"] as const;
  const rowLabel: Record<string, string> = { supports: "Supports", contradicts: "Contradicts", context: "Context" };
  const m = { l: 96, r: 20, t: 12, b: 30 };
  const rh = 34;
  const H = m.t + rows.length * rh + m.b;
  const t0 = Math.min(...points.map((p) => p.date.getTime()));
  const t1 = Math.max(Date.now(), ...points.map((p) => p.date.getTime()));
  const span = Math.max(1, t1 - t0);
  const X = (t: number) => m.l + ((t - t0) / span) * (W - m.l - m.r);
  const Y = (s: string) => m.t + rows.indexOf(s as (typeof rows)[number]) * rh + rh / 2;
  const months = Math.max(1, Math.round(span / (30 * 86400_000)));
  const step = Math.max(1, Math.ceil(months / 6));
  const ticks: Date[] = [];
  const start = new Date(t0);
  for (let d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1)); d.getTime() <= t1; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + step, 1))) ticks.push(d);
  const color = (s: string) => (s === "supports" ? "var(--color-good)" : s === "contradicts" ? "var(--color-bad)" : "var(--color-ink-3)");

  const mark = (p: Pt) => {
    const x = X(p.date.getTime());
    const y = Y(p.stance);
    const c = color(p.stance);
    const shape = SHAPES[p.label] ?? "circle";
    const common = { fill: c, fillOpacity: p.label === "observed_fact" ? 0.85 : 0.25, stroke: c, strokeWidth: 1.5 };
    if (shape === "square") return <rect x={x - 5} y={y - 5} width={10} height={10} {...common} />;
    if (shape === "diamond") return <path d={`M${x} ${y - 6}l6 6l-6 6l-6 -6z`} {...common} />;
    if (shape === "triangle") return <path d={`M${x} ${y - 6}l6 11h-12z`} {...common} />;
    return <circle cx={x} cy={y} r={5.5} {...common} />;
  };

  return (
    <figure>
      <div className="overflow-x-auto"><svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[560px]" role="img" aria-label="Evidence timeline by date first seen">
        {rows.map((r) => (
          <g key={r}>
            <line x1={m.l} x2={W - m.r} y1={Y(r)} y2={Y(r)} stroke="var(--color-rule)" />
            <text x={m.l - 10} y={Y(r) + 4} textAnchor="end" fontSize="11.5" fill="var(--color-ink-2)">{rowLabel[r]}</text>
          </g>
        ))}
        {ticks.map((d) => (
          <text key={d.toISOString()} x={X(d.getTime())} y={H - 10} textAnchor="middle" fontSize="11" fill="var(--color-ink-3)" className="num">
            {d.toISOString().slice(0, 7)}
          </text>
        ))}
        {points.map((p) => (
          <a key={p.id} href={`#claim-${p.id}`}>
            <title>{`${p.date.toISOString().slice(0, 10)} · ${p.label.replace("_", " ")}\n${p.text}`}</title>
            {mark(p)}
          </a>
        ))}
      </svg></div>
      <figcaption className="mt-1 text-[11.5px] text-ink-3">
        Position: date the system first saw the source. Shape: ● observed, ■ source claim, ◆ interpretation, ▲ forecast. Filled marks are observed facts.
      </figcaption>
    </figure>
  );
}
