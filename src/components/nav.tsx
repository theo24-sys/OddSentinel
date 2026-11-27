"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Overview", index: "01", group: "Workspace" },
  { href: "/fixtures", label: "Fixtures", index: "02", group: "Workspace" },
  { href: "/opportunities", label: "Opportunity board", index: "03", group: "Workspace" },
  { href: "/quick-analysis", label: "Quick analysis", index: "04", group: "Workspace" },
  { href: "/bet-builder", label: "Bet builder", index: "05", group: "Workspace" },
  { href: "/performance", label: "Model performance", index: "06", group: "Analytics" },
  { href: "/pipeline", label: "Data health", index: "07", group: "Analytics" },
];

export function Nav() {
  const pathname = usePathname();
  const groups = ["Workspace", "Analytics"];

  return (
    <nav aria-label="Main navigation" className="flex items-center gap-4 overflow-x-auto lg:block lg:space-y-7">
      {groups.map((group) => (
        <div key={group} className="shrink-0 lg:shrink">
          <p className="hidden px-3 pb-2 font-mono text-[9px] uppercase tracking-[0.15em] text-ink-400 lg:block">
            {group}
          </p>
          <div className="flex gap-1 lg:flex-col">
            {LINKS.filter((link) => link.group === group).map((link) => {
              const active = link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex shrink-0 items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-2 text-xs transition-colors lg:w-full ${
                    active
                      ? "border-accent-600/10 bg-accent-50 font-semibold text-accent-700 lg:border-l-2 lg:border-l-accent-600"
                      : "text-ink-600 hover:bg-ink-50 hover:text-ink-900"
                  }`}
                >
                  <span
                    className={`grid h-7 w-7 shrink-0 place-items-center rounded-md font-mono text-[9px] ${
                      active ? "bg-white text-accent-700 shadow-sm" : "bg-ink-100 text-ink-500"
                    }`}
                  >
                    {link.index}
                  </span>
                  <span className="whitespace-nowrap">{link.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
