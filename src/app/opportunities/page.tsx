import Link from "next/link";
import { getActionableRecommendations, getAggregatePerformance, getRecommendations } from "@/lib/data/store";
import { DailyBriefPanel } from "@/components/daily-brief-panel";
import { ShadowModeNotice } from "@/components/validation-notice";
import { Card, CardBody, CardHead, EmptyState, StatTile, StatusBadge } from "@/components/ui";
import { formatKickoff, odds, pct, signedPct } from "@/lib/format";
import type { RecommendationStatus } from "@/lib/domain/types";

export const dynamic = "force-dynamic";

const FILTERS: { key: string; label: string; statuses: RecommendationStatus[] | null }[] = [
  { key: "value", label: "Value", statuses: ["STRONG_VALUE", "POTENTIAL_VALUE"] },
  { key: "all", label: "All flagged", statuses: null },
  { key: "strong", label: "Strong value", statuses: ["STRONG_VALUE"] },
  { key: "potential", label: "Potential value", statuses: ["POTENTIAL_VALUE"] },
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
  // The board can hold thousands of rows on a full global card; render a bounded page of them.
  const PAGE_SIZE = 120;
  const rows = matched.slice(0, PAGE_SIZE);

  const strong = actionable.filter((row) => row.status === "STRONG_VALUE");
  const averageEv =
    actionable.length === 0
      ? 0
      : actionable.reduce((total, row) => total + (row.expectedValue ?? 0), 0) / actionable.length;

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-verify-600/80">Value board</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight md:text-3xl">Opportunities</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-500">
          Every row is a model probability compared with a real, timestamped price. Certainty does not exist here: a
          selection is only published when data quality, confidence and expected value all clear their thresholds.
        </p>
      </header>

      <ShadowModeNotice
        roi={performance.result.roi}
        brier={performance.result.brier}
        evaluatedFixtures={performance.result.evaluated}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Actionable" value={actionable.length.toString()} accent="positive" note="Strong or potential value" />
        <StatTile label="Strong value" value={strong.length.toString()} note="EV ≥ 5% and confidence ≥ 55%" />
        <StatTile
          label="Average EV"
          value={signedPct(averageEv)}
          accent={averageEv > 0 ? "positive" : "negative"}
          note="Flat-stake, before stake sizing"
        />
        <StatTile label="Flagged avoid" value={all.filter((row) => row.status === "AVOID").length.toString()} note="Negative value at the price" />
      </div>

      <DailyBriefPanel />

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((filter) => {
          const count = filter.statuses ? all.filter((row) => filter.statuses?.includes(row.status)).length : all.length;
          return (
            <Link
              key={filter.key}
              href={filter.key === "value" ? "/opportunities" : `/opportunities?status=${filter.key}`}
              className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                active.key === filter.key
                  ? "border-verify-600/40 bg-verify-600/10 text-verify-700"
                  : "border-ink-900/15 text-ink-600 hover:bg-ink-900/[0.05]"
              }`}
            >
              {filter.label}
              <span className="ml-1.5 font-mono text-[10px] text-ink-500">{count}</span>
            </Link>
          );
        })}
      </div>

      <Card>
        <CardHead
          title={active.label}
          hint={`Edge compares the model probability with the de-vigged market probability where the full book was captured. Showing ${rows.length} of ${matched.length} flagged selections.`}
        />
        <CardBody className="p-0">
          {rows.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="Nothing on the board for this filter"
                description="Recommendations are withheld when the evidence is weak. An empty board is a valid and often correct outcome."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-xs">
                <thead className="text-[10px] uppercase tracking-[0.12em] text-ink-500">
                  <tr className="border-b border-ink-900/10">
                    <th className="px-5 py-2.5 font-medium">Kickoff</th>
                    <th className="px-3 py-2.5 font-medium">Fixture</th>
                    <th className="px-3 py-2.5 font-medium">Selection</th>
                    <th className="px-3 py-2.5 text-right font-medium">Price</th>
                    <th className="px-3 py-2.5 text-right font-medium">Model</th>
                    <th className="px-3 py-2.5 text-right font-medium">Implied</th>
                    <th className="px-3 py-2.5 text-right font-medium">Edge</th>
                    <th className="px-3 py-2.5 text-right font-medium">EV</th>
                    <th className="px-3 py-2.5 text-right font-medium">Conf.</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={`${row.fixtureId}-${row.market}-${row.selection}-${row.line ?? "na"}`}
                      className="border-b border-ink-900/[0.08] last:border-0 hover:bg-ink-900/[0.02]"
                    >
                      <td className="px-5 py-3 font-mono text-[11px] text-ink-500">{formatKickoff(row.kickoffAt)}</td>
                      <td className="px-3 py-3">
                        <Link href={`/match/${row.fixtureId}`} className="text-ink-900 hover:text-verify-700">
                          {row.homeTeam} vs {row.awayTeam}
                        </Link>
                        <p className="text-[10px] text-ink-500">{row.competitionName}</p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="text-ink-800">{row.selectionLabel}</p>
                        <p className="text-[10px] text-ink-500">{row.marketName}</p>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-ink-900">
                        {odds(row.observedOdds)}
                        <p className="text-[10px] text-ink-500">{row.bookmaker ?? "—"}</p>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-ink-700">{pct(row.probability)}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-ink-500">
                        {pct(row.edge === null ? null : row.probability - row.edge)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono tabular-nums ${
                          (row.edge ?? 0) > 0 ? "text-verify-700" : "text-ink-600"
                        }`}
                      >
                        {signedPct(row.edge)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono tabular-nums ${
                          (row.expectedValue ?? 0) > 0 ? "text-verify-700" : "text-alert-600"
                        }`}
                      >
                        {signedPct(row.expectedValue)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-ink-600">{pct(row.confidence, 0)}</td>
                      <td className="px-3 py-3">
                        <StatusBadge status={row.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHead title="How to read this board" />
        <CardBody className="grid gap-3 text-xs leading-relaxed text-ink-600 sm:grid-cols-3">
          <p>
            <span className="text-ink-800">Probability</span> is the model estimate after the market blend.{" "}
            <span className="text-ink-800">Implied</span> is what the price says with the bookmaker margin removed.
          </p>
          <p>
            <span className="text-ink-800">Edge</span> is the gap between the two. Positive edge is not proof; it is a
            claim that the price is wrong, and the market is often right.
          </p>
          <p>
            <span className="text-ink-800">EV</span> is probability × odds − 1. It is measured at the captured price and
            expires when that price moves.
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
