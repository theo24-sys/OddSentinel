import Link from "next/link";
import {
  getActionableRecommendations,
  getAggregatePerformance,
  getCompetitionViews,
  getDatasetMeta,
  getFixtureViews,
} from "@/lib/data/store";
import { FixtureCard } from "@/components/fixture-card";
import { PredictionCard } from "@/components/prediction-card";
import { Card, CardBody, CardHead, EmptyState, StatTile } from "@/components/ui";
import { pct } from "@/lib/format";
import { Icon } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const [views, actionable, competitions, performance, meta] = await Promise.all([
    getFixtureViews(),
    getActionableRecommendations(),
    getCompetitionViews(),
    getAggregatePerformance(),
    getDatasetMeta(),
  ]);
  const upcoming = views.slice(0, 3);
  const top = actionable.slice(0, 3);
  const strong = actionable.filter((row) => row.status === "STRONG_VALUE");

  return (
    <div className="space-y-6">
      <header className="flex items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-accent-600">Matchday intelligence</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink-900 sm:text-3xl">Home</h1>
          <p className="mt-1.5 text-xs text-ink-500">
            {views.length} fixtures · {competitions.length} competitions ·{" "}
            {meta.hasSnapshot ? "latest live snapshot" : "waiting for first live sync"}
          </p>
        </div>
        <Link
          href="/fixtures"
          className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-accent-600 px-3 text-xs font-bold text-paper transition hover:bg-accent-500"
        >
          All fixtures
          <Icon name="arrow" className="h-4 w-4" />
        </Link>
      </header>

      <section aria-label="Current data summary" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile
          label="Fixtures"
          value={views.length.toString()}
          note={`${meta.competitions} competitions`}
          accent="default"
        />
        <StatTile
          label="Priced signals"
          value={actionable.length.toString()}
          note={`${strong.length} strong · no forced picks`}
          accent={actionable.length > 0 ? "positive" : "default"}
        />
        <StatTile
          label="Historical results"
          value={meta.historicalMatches.toLocaleString("en-GB")}
          note="Available for model training"
        />
        <StatTile
          label="Walk-forward accuracy"
          value={performance.result.evaluated > 0 ? pct(performance.result.accuracy, 1) : "—"}
          note={performance.result.evaluated > 0 ? `${performance.result.evaluated} real evaluations` : "No validated sample yet"}
        />
      </section>

      <section className="space-y-3">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Verified market signals</p>
            <h2 className="mt-1 text-lg font-semibold text-ink-900">Opportunities</h2>
          </div>
          <Link href="/opportunities" className="min-h-11 inline-flex items-center text-xs font-semibold text-accent-600">
            View all
          </Link>
        </div>
        {top.length > 0 ? (
          <div className="grid min-w-0 gap-3 xl:grid-cols-2">
            {top.map((row) => (
              <PredictionCard key={`${row.fixtureId}-${row.market}-${row.selection}-${row.line ?? "na"}`} row={row} />
            ))}
          </div>
        ) : (
          <EmptyState
            title="No opportunity has cleared the checks"
            description="Signals appear only when real model probabilities, market prices and quality thresholds are available. An empty board is a valid result."
          />
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Upcoming</p>
            <h2 className="mt-1 text-lg font-semibold text-ink-900">Fixture centre</h2>
          </div>
          <Link href="/fixtures" className="min-h-11 inline-flex items-center text-xs font-semibold text-accent-600">
            Browse slate
          </Link>
        </div>
        {upcoming.length > 0 ? (
          <div className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {upcoming.map((view) => <FixtureCard key={view.fixture.id} view={view} />)}
          </div>
        ) : (
          <EmptyState
            title="No upcoming fixtures in the current snapshot"
            description="When the live feed provides scheduled matches, they will appear here. ODDSINTEL does not fill the slate with sample data."
          />
        )}
      </section>

      {competitions.length > 0 ? (
        <Card>
          <CardHead
            title="Competition coverage"
            hint="Model availability follows real historical depth; probabilities are withheld when the training sample is insufficient."
            action={
              <Link href="/fixtures" className="min-h-11 inline-flex items-center text-xs font-semibold text-accent-600">
                Explore
              </Link>
            }
          />
          <CardBody className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {competitions.map((view) => (
              <Link
                key={view.competition.id}
                href={`/fixtures?competition=${view.competition.id}`}
                className="flex min-h-16 items-center justify-between gap-3 rounded-xl border border-ink-100 bg-ink-50 px-3 py-2.5 transition hover:border-accent-600/40"
              >
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-ink-900">{view.competition.name}</span>
                  <span className="mt-1 block text-[10px] text-ink-500">
                    {view.historicalMatches} results · {view.scheduledFixtures} fixtures
                  </span>
                </span>
                <span className="shrink-0 rounded-full border border-ink-200 px-2 py-1 text-[9px] font-medium text-ink-600">
                  {view.model.matchesUsed >= 60 ? `Tier ${view.competition.coverage.level}` : "Building history"}
                </span>
              </Link>
            ))}
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
