import Link from "next/link";
import {
  getActionableRecommendations,
  getAggregatePerformance,
  getCompetitionViews,
  getDatasetMeta,
  getFixtureViews,
} from "@/lib/data/store";
import {
  Card,
  CardBody,
  CardHead,
  CoverageBadge,
  EmptyState,
  ProbabilityBar,
  StatTile,
  StatusBadge,
} from "@/components/ui";
import { ShadowModeNotice } from "@/components/validation-notice";
import { formatKickoff, number, odds, pct, signedPct } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const [views, actionable, competitions, performance, meta] = await Promise.all([
    getFixtureViews(),
    getActionableRecommendations(),
    getCompetitionViews(),
    getAggregatePerformance(),
    getDatasetMeta(),
  ]);
  const strong = actionable.filter((row) => row.status === "STRONG_VALUE");

  const marketsAnalysed = views.reduce((total, view) => total + (view.prediction?.markets.length ?? 0), 0);
  const pricedMarkets = views.reduce(
    (total, view) => total + (view.prediction?.markets.filter((market) => market.observedOdds !== null).length ?? 0),
    0,
  );
  const top = actionable.slice(0, 6);
  const gatedCompetitions = competitions.filter((view) => view.competition.coverage.level !== "A");
  const nextFixture = views[0];

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="eyebrow">Overview / Current slate</p>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-ink-950">Analysis dashboard</h1>
          <p className="mt-1 text-xs text-ink-500">
            {views.length} fixtures · {meta.competitions} competitions · model and market signals
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/performance"
            className="rounded-lg border border-ink-200 bg-surface px-3 py-2 text-xs font-medium text-ink-700 shadow-sm transition hover:border-ink-300 hover:bg-ink-50"
          >
            View model performance
          </Link>
          <Link
            href="/fixtures"
            className="rounded-lg bg-accent-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-accent-700"
          >
            Explore fixtures
          </Link>
        </div>
      </header>

      <ShadowModeNotice
        roi={performance.result.roi}
        brier={performance.result.brier}
        evaluatedFixtures={performance.result.evaluated}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Fixtures in slate"
          value={views.length.toString()}
          note={`${meta.competitions} competitions · ${marketsAnalysed.toLocaleString("en-GB")} markets modelled`}
        />
        <StatTile
          label="Markets with prices"
          value={pricedMarkets.toLocaleString("en-GB")}
          note="Unpriced markets are excluded from value checks"
        />
        <StatTile
          label="Qualified signals"
          value={actionable.length.toString()}
          accent={actionable.length > 0 ? "positive" : "default"}
          note={`${strong.length} strong · ${actionable.length - strong.length} potential`}
        />
        <StatTile
          label="Walk-forward accuracy"
          value={performance.result.evaluated > 0 ? pct(performance.result.accuracy, 1) : "—"}
          note={
            performance.result.evaluated > 0
              ? `Brier ${number(performance.result.brier, 3)} · ${performance.result.evaluated} evaluated`
              : "No real backtest sample yet"
          }
          accent="default"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHead
            title="Top opportunities"
            hint="Ranked by expected value, not by probability. A 75% chance at a short price is not automatically value."
            action={
              <Link
                href="/opportunities"
                className="rounded-lg border border-ink-200 px-3 py-1.5 text-xs font-medium text-ink-700 transition hover:bg-ink-50"
              >
                Open board
              </Link>
            }
          />
          <CardBody className="p-0">
            {top.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  title="No selection cleared the value thresholds"
                  description="That is a valid outcome. The engine withholds recommendations when data quality, confidence or price do not support one."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-xs">
                  <thead className="bg-ink-50 text-[10px] uppercase tracking-[0.1em] text-ink-500">
                    <tr className="border-b border-ink-100">
                      <th className="px-5 py-3 font-medium">Kickoff</th>
                      <th className="px-3 py-3 font-medium">Fixture</th>
                      <th className="px-3 py-3 font-medium">Market signal</th>
                      <th className="px-3 py-3 text-right font-medium">Price</th>
                      <th className="px-3 py-3 text-right font-medium">Probability</th>
                      <th className="px-3 py-3 text-right font-medium">EV</th>
                      <th className="px-3 py-3 font-medium">Gate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {top.map((row) => (
                      <tr
                        key={`${row.fixtureId}-${row.market}-${row.selection}-${row.line ?? "na"}`}
                        className="border-b border-ink-100 last:border-0 hover:bg-ink-50/70"
                      >
                        <td className="px-5 py-3 font-mono text-[10px] text-ink-500">{formatKickoff(row.kickoffAt)}</td>
                        <td className="px-3 py-2.5">
                          <Link href={`/match/${row.fixtureId}`} className="text-ink-900 hover:text-verify-700">
                            {row.homeTeam} vs {row.awayTeam}
                          </Link>
                          <p className="text-[10px] text-ink-500">{row.competitionName}</p>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="text-ink-800">{row.selectionLabel}</p>
                          <p className="text-[10px] text-ink-500">{row.marketName}</p>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-800">
                          {odds(row.observedOdds)}
                          <p className="text-[10px] text-ink-500">{row.bookmaker ?? "—"}</p>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-800">
                          {pct(row.probability)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                            (row.expectedValue ?? 0) > 0 ? "text-verify-700" : "text-alert-600"
                          }`}
                        >
                          {signedPct(row.expectedValue)}
                        </td>
                        <td className="px-3 py-2.5">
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

        <div className="space-y-4">
          {nextFixture ? (
            <Card>
              <CardHead
                title="Next fixture"
                hint={`${nextFixture.competition.name} · ${formatKickoff(nextFixture.fixture.kickoffAt)}`}
                action={
                  <Link
                    href={`/match/${nextFixture.fixture.id}`}
                    className="text-[11px] font-semibold text-accent-700 hover:text-accent-600"
                  >
                    Match detail →
                  </Link>
                }
              />
              <CardBody>
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 truncate text-sm font-semibold text-ink-900">{nextFixture.homeTeam.name}</p>
                  <span className="text-[10px] font-medium uppercase tracking-wide text-ink-400">vs</span>
                  <p className="min-w-0 truncate text-right text-sm font-semibold text-ink-900">{nextFixture.awayTeam.name}</p>
                </div>
                {nextFixture.prediction ? (
                  <>
                    <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                      {[
                        { label: "Home", value: nextFixture.prediction.outcomes.home },
                        { label: "Draw", value: nextFixture.prediction.outcomes.draw },
                        { label: "Away", value: nextFixture.prediction.outcomes.away },
                      ].map((outcome) => (
                        <div key={outcome.label}>
                          <p className="font-mono text-lg font-semibold tabular-nums text-ink-900">
                            {pct(outcome.value, 0)}
                          </p>
                          <p className="mt-0.5 text-[10px] text-ink-500">{outcome.label}</p>
                        </div>
                      ))}
                    </div>
                    <div className="mt-3">
                      <ProbabilityBar
                        home={nextFixture.prediction.outcomes.home}
                        draw={nextFixture.prediction.outcomes.draw}
                        away={nextFixture.prediction.outcomes.away}
                        homeLabel={nextFixture.homeTeam.name}
                        awayLabel={nextFixture.awayTeam.name}
                      />
                    </div>
                    <div className="mt-4 flex items-center justify-between border-t border-ink-100 pt-3 text-[10px]">
                      <span className="text-ink-500">Expected goals</span>
                      <span className="font-mono tabular-nums text-ink-700">
                        {number(nextFixture.prediction.expectedGoals.home, 2)} –{" "}
                        {number(nextFixture.prediction.expectedGoals.away, 2)}
                      </span>
                    </div>
                  </>
                ) : (
                  <p className="mt-4 rounded-lg border border-caution-500/20 bg-caution-500/[0.05] px-3 py-3 text-xs leading-relaxed text-caution-700">
                    Live fixture data is available. Model output is withheld until this competition has 60 real
                    historical matches.
                  </p>
                )}
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHead title="Model controls" hint="Current publication and pricing settings." />
            <CardBody className="space-y-3 text-xs leading-relaxed text-ink-700">
              <div className="flex items-start justify-between gap-3">
                <span className="text-ink-500">Dixon-Coles rho</span>
                <span className="text-right font-mono text-ink-800">
                  {competitions
                    .map((view) => `${view.competition.name.split(" ")[0]} ${view.model.matchesUsed >= 60 ? view.model.rho.toFixed(3) : "n/a"}`)
                    .join(" · ")}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-ink-500">Market blend</span>
                <span className="text-right font-mono text-ink-800">15% toward no-vig</span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-ink-500">Odds freshness</span>
                <span className="text-right font-mono text-ink-800">180 minutes</span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-ink-500">Publication gate</span>
                <span className="text-right font-mono text-ink-800">data ≥ 55% · conf ≥ 40%</span>
              </div>
              <p className="border-t border-ink-100 pt-3 text-ink-500">
                Corners, cards, first-half and player markets are deliberately unpublished: there is no trained model for
                them, and the goal model cannot stand in.
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHead title="Competition coverage" hint="Historical depth and scheduled fixtures." />
            <CardBody className="space-y-2 p-0">
              {competitions.map((view) => (
                <Link
                  key={view.competition.id}
                  href={`/fixtures?competition=${view.competition.id}`}
                  className="flex items-center justify-between gap-2 border-b border-ink-900/[0.08] px-5 py-2.5 last:border-0 hover:bg-ink-900/[0.03]"
                >
                  <div>
                    <p className="text-xs text-ink-800">{view.competition.name}</p>
                    <p className="text-[10px] text-ink-500">
                      {view.competition.country} · {view.historicalMatches} matches · {view.scheduledFixtures} scheduled
                    </p>
                  </div>
                  <CoverageBadge level={view.competition.coverage.level} />
                </Link>
              ))}
            </CardBody>
          </Card>
        </div>
      </div>

      {gatedCompetitions.length > 0 ? (
        <div className="rounded-lg border border-caution-500/20 bg-caution-500/[0.05] px-5 py-4 text-xs leading-relaxed text-caution-700/80">
          <span className="font-semibold text-caution-700">Coverage gating in effect.</span>{" "}
          {gatedCompetitions
            .map((view) => `${view.competition.name} (level ${view.competition.coverage.level})`)
            .join(" and ")}{" "}
          are visible for analysis but cannot receive recommendations, because the data-quality gate is not met. A
          heavily covered league is not the same asset as a lightly covered one.
        </div>
      ) : null}
    </div>
  );
}
