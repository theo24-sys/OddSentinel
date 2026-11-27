"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/icons";

export function NotificationButton({
  attention,
  message,
  warnings,
}: {
  attention: boolean;
  message: string;
  warnings: string[];
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Open data notifications"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="relative grid h-11 w-11 place-items-center rounded-xl border border-ink-100 bg-surface text-ink-600 transition hover:border-ink-300 hover:text-ink-900"
      >
        <Icon name="bell" />
        {attention ? <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-caution-500 ring-2 ring-surface" /> : null}
      </button>
      {open ? (
        <div className="absolute right-0 top-full z-50 mt-2 w-[min(21rem,calc(100vw-2rem))] rounded-2xl border border-ink-100 bg-surface p-4 shadow-2xl">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-ink-900">Data updates</p>
            <span className={`h-2 w-2 rounded-full ${attention ? "bg-caution-500" : "bg-verify-600"}`} />
          </div>
          <p className="mt-2 text-xs leading-relaxed text-ink-600">{message}</p>
          {warnings.length > 0 ? (
            <ul className="mt-2 space-y-1 border-t border-ink-100 pt-2">
              {warnings.slice(0, 3).map((warning) => (
                <li key={warning} className="text-[11px] leading-relaxed text-caution-700">
                  {warning}
                </li>
              ))}
            </ul>
          ) : null}
          <Link
            href="/pipeline"
            onClick={() => setOpen(false)}
            className="mt-3 flex min-h-11 items-center justify-between rounded-xl bg-ink-50 px-3 text-xs font-semibold text-accent-600"
          >
            Open data health
            <Icon name="arrow" className="h-4 w-4" />
          </Link>
        </div>
      ) : null}
    </div>
  );
}
