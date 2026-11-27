import { getCompetitionViews, getFixtureViews } from "@/lib/data/store";
import { FixtureCard } from "@/components/fixture-card";
import { FixtureFilters } from "@/components/fixture-filters";
import { Card, CardBody, CardHead, EmptyState } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function FixturesPage({
  searchParams,
}: {
  searchParams: Promise<{ competition?: string }>;
}) {
  const { competition: competitionFilter } = await searchParams;
  const [competitions, views] = await Promise.all([getCompetitionViews(), getFixtureViews()]);
  const filtered = competitionFilter
    ? views.filter((view) => view.competition.id === competitionFilter)
    : views;

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow text-accent-600">Live schedule</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink-900">Fixtures</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-500">
            {filtered.length} {filtered.length === 1 ? "match" : "matches"}
            {competitionFilter ? " in this competition" : ` across ${competitions.length} competitions`}.
          </p>
        </div>
        <FixtureFilters
          competitions={competitions.map((view) => view.competition)}
          activeCompetition={competitionFilter}
        />
      </header>

      {filtered.length > 0 ? (
        <div className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((view) => (
            <FixtureCard key={view.fixture.id} view={view} />
          ))}
        </div>
      ) : (
        <EmptyState
          title={competitionFilter ? "No scheduled fixtures for this competition" : "No live fixtures available"}
          description="The fixture list is populated from the latest verified data snapshot. No matches are invented when a feed is empty or unavailable."
        />
      )}

      {competitions.length > 0 ? (
        <details className="group">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between rounded-xl border border-ink-100 bg-surface px-4 text-sm font-semibold text-ink-800 [&::-webkit-details-marker]:hidden">
            Competition coverage
            <span className="text-xs font-normal text-ink-500">{competitions.length} competitions</span>
          </summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {competitions.map((view) => (
              <Card key={view.competition.id}>
                <CardHead title={view.competition.name} hint={view.competition.country} />
                <CardBody className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-[10px] text-ink-500">Historical matches</p>
                    <p className="mt-1 font-mono text-ink-900">{view.historicalMatches}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-ink-500">Scheduled</p>
                    <p className="mt-1 font-mono text-ink-900">{view.scheduledFixtures}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-ink-500">Teams rated</p>
                    <p className="mt-1 font-mono text-ink-900">{view.teamCount}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-ink-500">Model coverage</p>
                    <p className="mt-1 font-mono text-ink-900">
                      {view.model.matchesUsed >= 60 ? `Tier ${view.competition.coverage.level}` : "Insufficient history"}
                    </p>
                  </div>
                </CardBody>
              </Card>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
