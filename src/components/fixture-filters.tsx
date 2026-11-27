"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { Competition } from "@/lib/domain/types";
import { Icon } from "@/components/icons";

export function FixtureFilters({
  competitions,
  activeCompetition,
}: {
  competitions: Competition[];
  activeCompetition?: string;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const active = competitions.find((competition) => competition.id === activeCompetition);

  function choose(id?: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (id) params.set("competition", id);
    else params.delete("competition");
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
    setOpen(false);
  }

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="flex min-h-11 items-center gap-2 rounded-xl border border-ink-200 bg-surface px-4 text-sm font-medium text-ink-800 transition hover:border-accent-600/50"
      >
        <Icon name="filter" className="h-4 w-4 text-accent-600" />
        <span>Filter fixtures</span>
        <span className="max-w-36 truncate text-ink-500">{active?.name ?? "All competitions"}</span>
      </button>

      {open ? (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/65 sm:items-center sm:p-4">
          <button
            type="button"
            aria-label="Close competition filters"
            className="absolute inset-0 h-full w-full cursor-default"
            onClick={() => setOpen(false)}
          />
          <section
            aria-labelledby="fixture-filter-title"
            aria-modal="true"
            className="relative max-h-[85dvh] w-full overflow-y-auto rounded-t-3xl border border-ink-100 bg-surface p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:max-w-lg sm:rounded-3xl"
            role="dialog"
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-ink-300 sm:hidden" />
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-accent-600">Fixtures</p>
                <h2 id="fixture-filter-title" className="mt-1 text-lg font-semibold text-ink-900">
                  Filter by competition
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="grid h-11 w-11 place-items-center rounded-full bg-ink-50 text-ink-700"
                aria-label="Close filters"
              >
                ×
              </button>
            </div>

            <div className="mt-4 space-y-2">
              <button
                type="button"
                onClick={() => choose()}
                className={`flex min-h-12 w-full items-center justify-between rounded-xl border px-4 text-left text-sm ${
                  !activeCompetition
                    ? "border-accent-600/50 bg-accent-600/10 text-ink-900"
                    : "border-ink-100 bg-ink-50 text-ink-700"
                }`}
              >
                All competitions
                {!activeCompetition ? <span className="text-accent-600">Selected</span> : null}
              </button>
              {competitions.map((competition) => (
                <button
                  key={competition.id}
                  type="button"
                  onClick={() => choose(competition.id)}
                  className={`flex min-h-12 w-full items-center justify-between rounded-xl border px-4 text-left text-sm ${
                    activeCompetition === competition.id
                      ? "border-accent-600/50 bg-accent-600/10 text-ink-900"
                      : "border-ink-100 bg-ink-50 text-ink-700"
                  }`}
                >
                  {competition.name}
                  {activeCompetition === competition.id ? <span className="text-accent-600">Selected</span> : null}
                </button>
              ))}
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}
