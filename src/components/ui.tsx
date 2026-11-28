import Link from "next/link";
import type { ReactNode } from "react";

export function DemoBadge({ show = true }: { show?: boolean }) {
  if (!show) return null;
  return (
    <span
      title="Fictional record for design review"
      className="inline-flex items-center rounded-sm border border-demo/40 bg-demo-soft px-1.5 py-px text-[10px] font-bold tracking-wider text-demo uppercase"
    >
      Demo
    </span>
  );
}

const LABELS: Record<string, { text: string; cls: string; hint: string }> = {
  observed_fact: { text: "Observed", cls: "text-good border-good/40", hint: "Directly observed or measured, per the source" },
  source_claim: { text: "Source claim", cls: "text-ink-2 border-rule-2", hint: "Reported by a source; not independently verified" },
  interpretation: { text: "Interpretation", cls: "text-accent border-accent/40", hint: "An inference drawn from evidence" },
  forecast: { text: "Forecast", cls: "text-warn border-warn/40", hint: "A statement about the future" },
  user_judgment: { text: "Your judgment", cls: "text-ink border-ink/40", hint: "Entered by you" },
};

export function ClaimLabel({ label }: { label: string }) {
  const l = LABELS[label] ?? { text: label, cls: "text-ink-2 border-rule-2", hint: "" };
  return (
    <span title={l.hint} className={`inline-flex rounded-sm border px-1.5 py-px text-[10px] font-semibold tracking-wide uppercase ${l.cls}`}>
      {l.text}
    </span>
  );
}

export function Stance({ stance }: { stance: string }) {
  const m: Record<string, string> = { supports: "text-good", contradicts: "text-bad", context: "text-ink-3" };
  const t: Record<string, string> = { supports: "Supports", contradicts: "Contradicts", context: "Context" };
  return <span className={`text-[11px] font-semibold ${m[stance] ?? ""}`}>{t[stance] ?? stance}</span>;
}

export function Panel({ title, eyebrow, action, children, className = "" }: { title?: ReactNode; eyebrow?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-md border border-rule bg-panel ${className}`}>
      {(title || eyebrow || action) && (
        <header className="flex items-baseline justify-between gap-3 border-b border-rule px-4 py-2.5">
          <div>
            {eyebrow && <div className="eyebrow">{eyebrow}</div>}
            {title && <h2 className="text-[15px]">{title}</h2>}
          </div>
          {action}
        </header>
      )}
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-3 text-[13px] text-ink-3">{children}</p>;
}

/** A 0..1 value with its methodology on hover. Null means "not enough evidence", shown as such. */
export function ScoreBar({ value, label, title }: { value: number | null | undefined; label?: string; title?: string }) {
  return (
    <div className="flex items-center gap-2" title={title}>
      {label && <span className="w-40 shrink-0 text-[12px] text-ink-2">{label}</span>}
      {value == null ? (
        <span className="text-[11px] text-ink-3 italic">not enough evidence</span>
      ) : (
        <>
          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-rule" role="meter" aria-valuemin={0} aria-valuemax={1} aria-valuenow={value} aria-label={label}>
            <div className="h-full bg-ink-2" style={{ width: `${Math.round(value * 100)}%` }} />
          </div>
          <span className="num text-[11px] text-ink-2">{value.toFixed(2)}</span>
        </>
      )}
    </div>
  );
}

export function Ago({ date }: { date: Date | string | null | undefined }) {
  if (!date) return <span className="text-ink-3">never</span>;
  const d = typeof date === "string" ? new Date(date) : date;
  const s = (Date.now() - d.getTime()) / 1000;
  const txt = s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
  return (
    <time dateTime={d.toISOString()} title={d.toISOString()} className="num text-[11px] text-ink-3">
      {txt}
    </time>
  );
}

export function DateText({ date }: { date: Date | string | null | undefined }) {
  if (!date) return <span className="text-ink-3">unknown</span>;
  const d = typeof date === "string" ? new Date(date) : date;
  return <time dateTime={d.toISOString()} className="num text-[12px]">{d.toISOString().slice(0, 10)}</time>;
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-rule pb-4">
      <div>
        <h1 className="text-[26px] leading-tight">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-[13px] text-ink-2">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  // External URLs come from sources: only http(s) is rendered as a link, opened without referrer.
  const ok = /^https?:\/\//i.test(href) && !href.includes("demo.invalid");
  if (!ok) return <span className="text-ink-2">{children}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="underline decoration-rule-2 underline-offset-2 hover:decoration-ink">
      {children}
    </a>
  );
}

export function Button({ children, kind = "default", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "default" | "primary" | "quiet" }) {
  const cls =
    kind === "primary"
      ? "bg-ink text-paper hover:opacity-90"
      : kind === "quiet"
        ? "text-ink-2 hover:text-ink"
        : "border border-rule-2 bg-panel hover:border-ink-3";
  return (
    <button {...p} className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium disabled:opacity-50 ${cls} ${p.className ?? ""}`}>
      {children}
    </button>
  );
}

export const inputCls = "w-full rounded-md border border-rule-2 bg-panel px-2.5 py-1.5 text-[13px] placeholder:text-ink-3";

export function NavLink({ href, children, active }: { href: string; children: ReactNode; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`block rounded-md px-2.5 py-1.5 text-[13px] ${active ? "bg-accent-soft font-semibold text-ink" : "text-ink-2 hover:bg-rule/50 hover:text-ink"}`}
    >
      {children}
    </Link>
  );
}

export const SECTOR_VAR: Record<string, string> = {
  "sector-1": "var(--color-sector-1)",
  "sector-2": "var(--color-sector-2)",
  "sector-3": "var(--color-sector-3)",
  "sector-4": "var(--color-sector-4)",
  "sector-5": "var(--color-sector-5)",
  "sector-6": "var(--color-sector-6)",
};
