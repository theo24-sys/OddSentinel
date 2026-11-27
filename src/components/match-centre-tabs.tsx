"use client";

import { useState, type ReactNode } from "react";

const TABS = ["Overview", "Statistics", "Odds", "Predictions", "Insights"] as const;
export type MatchCentreTab = (typeof TABS)[number];

export function MatchCentreTabs({
  content,
}: {
  content: Record<MatchCentreTab, ReactNode>;
}) {
  const [active, setActive] = useState<MatchCentreTab>("Overview");
  const panelId = `match-tab-${active.toLowerCase()}`;

  return (
    <div>
      <div
        aria-label="Match centre sections"
        className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-1 overflow-x-auto border-b border-ink-100 px-4 sm:mx-0 sm:px-0"
        role="tablist"
      >
        {TABS.map((tab) => (
          <button
            key={tab}
            id={`tab-${tab.toLowerCase()}`}
            aria-controls={`match-tab-${tab.toLowerCase()}`}
            aria-selected={active === tab}
            className={`min-h-12 shrink-0 snap-start border-b-2 px-3 text-xs font-semibold transition-colors sm:px-4 ${
              active === tab
                ? "border-accent-600 text-accent-600"
                : "border-transparent text-ink-500 hover:text-ink-800"
            }`}
            onClick={() => setActive(tab)}
            role="tab"
            type="button"
          >
            {tab}
          </button>
        ))}
      </div>
      <section
        aria-labelledby={`tab-${active.toLowerCase()}`}
        className="pt-4"
        id={panelId}
        role="tabpanel"
        tabIndex={0}
      >
        {content[active]}
      </section>
    </div>
  );
}
