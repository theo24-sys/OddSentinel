"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/icons";

const PRIMARY_LINKS = [
  { href: "/", label: "Home", icon: "home" as const },
  { href: "/fixtures", label: "Fixtures", icon: "fixtures" as const },
  { href: "/quick-analysis", label: "Analysis", icon: "analysis" as const },
  { href: "/opportunities", label: "Opportunities", icon: "opportunities" as const },
  { href: "/profile", label: "Profile", icon: "profile" as const },
];

const DESKTOP_GROUPS = [
  { title: "Workspace", links: PRIMARY_LINKS.slice(0, 4) },
  {
    title: "Tools",
    links: [
      { href: "/bet-builder", label: "Bet builder", icon: "analysis" as const },
      { href: "/performance", label: "Model performance", icon: "analysis" as const },
      { href: "/pipeline", label: "Data health", icon: "fixtures" as const },
      PRIMARY_LINKS[4],
    ],
  },
];

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Nav({ variant = "sidebar" }: { variant?: "sidebar" | "mobile" }) {
  const pathname = usePathname();

  if (variant === "mobile") {
    return (
      <nav aria-label="Primary navigation" className="grid grid-cols-5">
        {PRIMARY_LINKS.map((link) => {
          const active = isActive(pathname, link.href);
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-[3.75rem] flex-col items-center justify-center gap-1 px-1 text-[9px] font-medium transition-colors ${
                active ? "text-accent-600" : "text-ink-500 hover:text-ink-800"
              }`}
            >
              <Icon name={link.icon} className="h-5 w-5" />
              <span className="max-w-full truncate">{link.label}</span>
            </Link>
          );
        })}
      </nav>
    );
  }

  return (
    <nav aria-label="Main navigation" className="space-y-7 px-3">
      {DESKTOP_GROUPS.map((group) => (
        <div key={group.title}>
          <p className="px-3 pb-2 font-mono text-[9px] uppercase tracking-[0.16em] text-ink-500">{group.title}</p>
          <div className="space-y-1">
            {group.links.map((link) => {
              const active = isActive(pathname, link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-xs font-medium transition-colors ${
                    active
                      ? "bg-accent-600/10 text-accent-600"
                      : "text-ink-500 hover:bg-ink-50 hover:text-ink-900"
                  }`}
                >
                  <Icon name={link.icon} className="h-[18px] w-[18px]" />
                  <span>{link.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
