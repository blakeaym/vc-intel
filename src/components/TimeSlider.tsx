"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

/** Moves the map's "as of" date across the dates on which scores were snapshotted. */
export function TimeSlider({ dates, current }: { dates: string[]; current: string | null }) {
  const router = useRouter();
  const params = useSearchParams();
  const idx = current ? Math.max(0, dates.indexOf(current)) : dates.length - 1;
  const [i, setI] = useState(idx);
  if (dates.length === 0) return <p className="text-[12px] text-ink-3">No score history yet.</p>;
  const commit = (n: number) => {
    const p = new URLSearchParams(params.toString());
    if (n === dates.length - 1) p.delete("asOf");
    else p.set("asOf", dates[n]!);
    router.push(`?${p.toString()}`);
  };
  return (
    <label className="flex items-center gap-3 text-[12px] text-ink-2">
      <span>As of</span>
      <input
        type="range"
        min={0}
        max={dates.length - 1}
        value={i}
        onChange={(e) => setI(Number(e.target.value))}
        onMouseUp={() => commit(i)}
        onTouchEnd={() => commit(i)}
        onKeyUp={() => commit(i)}
        className="w-48 accent-[var(--color-accent)]"
        aria-valuetext={dates[i]}
      />
      <span className="num w-24">{i === dates.length - 1 ? "latest" : dates[i]}</span>
    </label>
  );
}
