"use client";

import { usePathname } from "next/navigation";
import { NavLink } from "./ui";

export const NAV = [
  { href: "/", label: "Overview" },
  { href: "/map", label: "Opportunity map" },
  { href: "/explore", label: "People and companies" },
  { href: "/theses", label: "Theses and forecasts" },
  { href: "/retro", label: "Retrospective lab" },
  { href: "/alerts", label: "Notifications" },
  { href: "/ops", label: "Data and operations" },
];

export function Nav() {
  const path = usePathname();
  const active = (h: string) => (h === "/" ? path === "/" : path.startsWith(h) || (h === "/map" && path.startsWith("/opportunities")));
  return (
    <>
      <nav aria-label="Primary" className="hidden space-y-0.5 md:block">
        {NAV.map((n) => (
          <NavLink key={n.href} href={n.href} active={active(n.href)}>
            {n.label}
          </NavLink>
        ))}
      </nav>
      <nav aria-label="Primary" className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 md:hidden">
        {NAV.map((n) => (
          <a
            key={n.href}
            href={n.href}
            aria-current={active(n.href) ? "page" : undefined}
            className={`shrink-0 rounded-full border px-3 py-1 text-[12px] whitespace-nowrap ${active(n.href) ? "border-ink bg-ink text-paper" : "border-rule-2 text-ink-2"}`}
          >
            {n.label}
          </a>
        ))}
      </nav>
    </>
  );
}
