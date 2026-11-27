import Link from "next/link";
import { getCompetitionViews, getFixtureViews } from "@/lib/data/store";
import { Card, CardBody, CardHead, CoverageBadge } from "@/components/ui";
import { formatKickoff, number, pct } from "@/lib/format";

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

  const competitionById = new Map(competitions.map((view) => [view.competition.id, view.competition]));

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-verify-600/80">Fixture ingestion</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight md:text-3xl">Global schedule</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-500">
          {views.length} scheduled fixtures across {competitions.length} competitions. Coverage differs by competition:
          the level badge is shown on every row, and it decides whether recommendations can be published at all.
        </p>
      </header>

      <div className="flex flex-wrap gap-2">
        <Link
          href="/fixtures"
          className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
            !competitionFilter
              ? "border-verify-600/40 bg-verify-600/10 text-verify-700"
              : "border-ink-900/15 text-ink-600 hover:bg-ink-900/[0.05]"
          }`}
        >
          All competitions
        </Link>
        {competitions.map((view) => (
          <Link
            key={view.competition.id}
            href={`/fixtures?competition=${view.competition.id}`}
            className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
              competitionFilter === view.competition.id
                ? "border-verify-600/40 bg-verify-600/10 text-verify-700"
                : "border-ink-900/15 text-ink-600 hover:bg-ink-900/[0.05]"
            }`}
          >
            {view.competition.name}
          </Link>
        ))}
      </div>

      <Card>
        <CardHead
          title="Scheduled fixtures"
          hint="Model columns are pre-kickoff probabilities from the current fit. Data quality scores feed the publication gate."
        />
        <CardBody className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-xs">
              <thead className="text-[10px] uppercase tracking-[0.12em] text-ink-500">
                <tr className="border-b border-ink-900/10">
                  <th className="px-5 py-2.5 font-medium">Kickoff (EAT)</th>
                  <th className="px-3 py-2.5 font-medium">Competition</th>
                  <th className="px-3 py-2.5 font-medium">Fixture</th>
                  <th className="px-3 py-2.5 font-medium">1X2 model</th>
                  <th className="px-3 py-2.5 text-right font-medium">xG</th>
                  <th className="px-3 py-2.5 text-right font-medium">Data</th>
                  <th className="px-3 py-2.5 text-right font-medium">Value lines</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((view) => {
                  const actionable =
                    view.prediction?.markets.filter(
                      (market) => market.status === "STRONG_VALUE" || market.status === "POTENTIAL_VALUE",
                    ).length ?? 0;
                  return (
                    <tr key={view.fixture.id} className="border-b border-ink-900/[0.08] last:border-0 hover:bg-ink-900/[0.02]">
                      <td className="px-5 py-3 font-mono text-[11px] text-ink-600">{formatKickoff(view.fixture.kickoffAt)}</td>
                      <td className="px-3 py-3">
                        <p className="text-[11px] text-ink-700">{view.competition.name}</p>
                        <CoverageBadge level={view.competition.coverage.level} />
                      </td>
                      <td className="px-3 py-3">
                        <Link href={`/match/${view.fixture.id}`} className="font-medium text-ink-900 hover:text-verify-700">
                          {view.homeTeam.name} <span className="text-ink-500">vs</span> {view.awayTeam.name}
                        </Link>
                        <p className="text-[10px] text-ink-500">{competitionById.get(view.competition.id)?.country}</p>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <div className="flex h-1.5 w-24 overflow-hidden rounded-full bg-ink-100">
                            {view.prediction ? (
                              <>
                                <div
                                  className="bg-verify-600/70"
                                  style={{ width: `${view.prediction.outcomes.home * 100}%` }}
                                />
                                <div
                                  className="bg-ink-400/60"
                                  style={{ width: `${view.prediction.outcomes.draw * 100}%` }}
                                />
                                <div className="bg-accent-600/70" style={{ width: `${view.prediction.outcomes.away * 100}%` }} />
                              </>
                            ) : null}
                          </div>
                          <span className="font-mono text-[10px] tabular-nums text-ink-500">
                            {view.prediction
                              ? `${pct(view.prediction.outcomes.home, 0)} / ${pct(view.prediction.outcomes.draw, 0)} / ${pct(view.prediction.outcomes.away, 0)}`
                              : "Insufficient history"}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-[11px] tabular-nums text-ink-600">
                        {view.prediction
                          ? `${number(view.prediction.expectedGoals.home, 2)} – ${number(view.prediction.expectedGoals.away, 2)}`
                          : "—"}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-[11px] tabular-nums text-ink-600">
                        {view.prediction ? pct(view.prediction.dataQuality, 0) : "—"}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {actionable > 0 ? (
                          <span className="rounded-full border border-verify-600/30 bg-verify-600/10 px-2 py-0.5 font-mono text-[10px] text-verify-700">
                            {actionable} value
                          </span>
                        ) : (
                          <span className="text-[10px] text-ink-500">none</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <Link href={`/match/${view.fixture.id}`} className="text-[11px] text-ink-600 hover:text-verify-700">
                          Match centre →
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filtered.length === 0 ? (
            <p className="px-5 py-6 text-xs text-ink-500">No scheduled fixtures for this competition.</p>
          ) : null}
        </CardBody>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        {competitions.map((view) => (
          <Card key={view.competition.id}>
            <CardBody className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-ink-800">{view.competition.name}</p>
                <CoverageBadge level={view.competition.coverage.level} />
              </div>
              <dl className="space-y-1 text-[11px] text-ink-500">
                <div className="flex justify-between">
                  <dt>History used</dt>
                  <dd className="font-mono text-ink-700">{view.historicalMatches} matches</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Teams rated</dt>
                  <dd className="font-mono text-ink-700">{view.teamCount}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Fitted rho</dt>
                  <dd className="font-mono text-ink-700">
                    {view.model.matchesUsed >= 60 ? view.model.rho.toFixed(3) : "Insufficient history"}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt>Bookmakers</dt>
                  <dd className="font-mono text-ink-700">{view.competition.coverage.odds ? "priced" : "unpriced"}</dd>
                </div>
              </dl>
            </CardBody>
          </Card>
        ))}
      </div>
    </div>
  );
}
