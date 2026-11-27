import Link from "next/link";
import { getActionableRecommendations, getAggregatePerformance, getRecommendations } from "@/lib/data/store";
import { DailyBriefPanel } from "@/components/daily-brief-panel";
import { PredictionCard } from "@/components/prediction-card";
import { ShadowModeNotice } from "@/components/validation-notice";
import { EmptyState, StatTile } from "@/components/ui";
import { signedPct } from "@/lib/format";
import type { RecommendationStatus } from "@/lib/domain/types";

export const dynamic = "force-dynamic";

const FILTERS: { key: string; label: string; statuses: RecommendationStatus[] | null }[] = [
  { key: "value", label: "Value", statuses: ["STRONG_VALUE", "POTENTIAL_VALUE"] },
  { key: "all", label: "All flagged", statuses: null },
  { key: "strong", label: "Strong", statuses: ["STRONG_VALUE"] },
  { key: "potential", label: "Potential", statuses: ["POTENTIAL_VALUE"] },
  { key: "avoid", label: "Avoid", statuses: ["AVOID"] },
  { key: "data", label: "Insufficient data", statuses: ["INSUFFICIENT_DATA"] },
];

export default async function OpportunitiesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { status } = await searchParams;
  const active = FILTERS.find((filter) => filter.key === status) ?? FILTERS[0];
  const [all, actionable, performance] = await Promise.all([
    getRecommendations(),
    getActionableRecommendations(),
    getAggregatePerformance(),
  ]);
  const matched = active.statuses ? all.filter((row) => active.statuses?.includes(row.status)) : all;
  const PAGE_SIZE = 120;
  const rows = matched.slice(0, PAGE_SIZE);
  const strong = actionable.filter((row) => row.status === "STRONG_VALUE");
  const averageEv =
    actionable.length === 0
      ? null
      : actionable.reduce((total, row) => total + (row.expectedValue ?? 0), 0) / actionable.length;

  return (
    <div className="space-y-5">
      <header>
        <p className="eyebrow text-accent-600">Market intelligence</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink-900">Opportunities</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-500">
          Model estimates compared with captured market prices. A signal is shown only when its data, confidence and
          price checks are available.
        </p>
      </header>

      <ShadowModeNotice
        roi={performance.result.roi}
        brier={performance.result.brier}
        evaluatedFixtures={performance.result.evaluated}
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Actionable" value={actionable.length.toString()} accent="positive" note="Verified value signals" />
        <StatTile label="Strong value" value={strong.length.toString()} note="Passed publication thresholds" />
        <StatTile
          label="Average EV"
          value={averageEv === null ? "—" : signedPct(averageEv)}
          accent={averageEv !== null && averageEv > 0 ? "positive" : "default"}
          note="At captured prices"
        />
        <StatTile label="Avoid" value={all.filter((row) => row.status === "AVOID").length.toString()} note="Negative value at price" />
      </div>

      <DailyBriefPanel />

      <div className="no-scrollbar -mx-4 flex snap-x gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
        {FILTERS.map((filter) => {
          const count = filter.statuses ? all.filter((row) => filter.statuses?.includes(row.status)).length : all.length;
          const href = filter.key === "value" ? "/opportunities" : `/opportunities?status=${filter.key}`;
          return (
            <Link
              key={filter.key}
              href={href}
              aria-current={active.key === filter.key ? "page" : undefined}
              className={`flex min-h-11 shrink-0 snap-start items-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors ${
                active.key === filter.key
                  ? "border-accent-600/40 bg-accent-600/10 text-accent-600"
                  : "border-ink-100 bg-surface text-ink-600 hover:border-ink-300"
              }`}
            >
              {filter.label}
              <span className="font-mono text-[10px] text-ink-500">{count}</span>
            </Link>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink-900">{active.label}</h2>
          <p className="mt-1 text-[11px] text-ink-500">Showing {rows.length} of {matched.length} selections</p>
        </div>
        <Link href="/performance" className="min-h-11 inline-flex items-center text-xs font-semibold text-accent-600">
          Model checks
        </Link>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="No verified selections for this filter"
          description="Recommendations remain empty when the data or model cannot support a reliable comparison. No opportunities are fabricated to fill the board."
        />
      ) : (
        <div className="grid min-w-0 gap-3 xl:grid-cols-2">
          {rows.map((row) => (
            <PredictionCard
              key={`${row.fixtureId}-${row.market}-${row.selection}-${row.line ?? "na"}`}
              row={row}
            />
          ))}
        </div>
      )}

      <details className="group rounded-2xl border border-ink-100 bg-surface">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold text-ink-800 [&::-webkit-details-marker]:hidden">
          How to read these signals
          <span className="text-xs font-normal text-ink-500">Probability · price · risk</span>
        </summary>
        <div className="grid gap-3 border-t border-ink-100 px-4 py-4 text-xs leading-relaxed text-ink-600 sm:grid-cols-3">
          <p><span className="font-semibold text-ink-800">Probability</span> is the model estimate after the market blend.</p>
          <p><span className="font-semibold text-ink-800">Fair odds</span> are the reciprocal of the model probability; available odds come from captured provider prices.</p>
          <p><span className="font-semibold text-ink-800">Expected value</span> is probability × odds − 1 at the captured price, and expires when that price moves.</p>
        </div>
      </details>
    </div>
  );
}
