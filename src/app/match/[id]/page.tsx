import Link from "next/link";
import { notFound } from "next/navigation";
import { getFixtureView } from "@/lib/data/store";
import type { MarketPrediction, MatchPrediction } from "@/lib/engine/predict";
import { AnalysisPanel } from "@/components/analysis-panel";
import { Icon } from "@/components/icons";
import { MatchCentreTabs, type MatchCentreTab } from "@/components/match-centre-tabs";
import {
  Card,
  CardBody,
  CardHead,
  CoverageBadge,
  EmptyState,
  FormPills,
  ProbabilityBar,
  ScorelineHeatmap,
  StatusBadge,
  WarningList,
} from "@/components/ui";
import { formatAge, formatKickoff, number, odds, pct, signedPct } from "@/lib/format";

export const dynamic = "force-dynamic";

function Metric({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <div className="rounded-xl border border-ink-100 bg-ink-50/60 px-3 py-3">
      <p className="text-[10px] text-ink-500">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-ink-900">{value}</p>
      {note ? <p className="mt-1 text-[10px] text-ink-500">{note}</p> : null}
    </div>
  );
}

function MarketPredictionCard({ market }: { market: MarketPrediction }) {
  return (
    <article className="rounded-xl border border-ink-100 bg-surface p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] text-ink-500">{market.marketName}</p>
          <h3 className="mt-1 text-sm font-semibold text-ink-900">{market.selectionLabel}</h3>
        </div>
        <StatusBadge status={market.status} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric label="Probability" value={pct(market.probability)} />
        <Metric label="Fair odds" value={odds(market.fairOdds)} />
        <Metric label="Available odds" value={odds(market.observedOdds)} note={market.bookmaker ?? "No captured price"} />
        <Metric label="Expected value" value={signedPct(market.expectedValue)} />
      </div>
    </article>
  );
}

function DistributionBars({ prediction }: { prediction: MatchPrediction }) {
  const matrix = prediction.matrix.probabilities;
  const size = matrix.length;
  const distribution = Array.from({ length: size }, (_, goals) => {
    const home = matrix[goals]?.reduce((sum, probability) => sum + probability, 0) ?? 0;
    const away = matrix.reduce((sum, row) => sum + (row[goals] ?? 0), 0);
    return { goals, home, away };
  });
  const max = Math.max(...distribution.flatMap((row) => [row.home, row.away]), 0.001);

  return (
    <Card>
      <CardHead title="Goal distribution" hint="Marginal probabilities derived from the model scoreline matrix." />
      <CardBody className="space-y-3">
        <div className="flex items-center gap-4 text-[10px] text-ink-500">
          <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-accent-600" />Home</span>
          <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-verify-600" />Away</span>
        </div>
        <div className="space-y-2.5">
          {distribution.slice(0, 6).map((row) => (
            <div key={row.goals} className="grid grid-cols-[2rem_1fr_1fr] items-center gap-2">
              <span className="text-[10px] text-ink-500">{row.goals} g</span>
              <span className="h-2 overflow-hidden rounded-full bg-ink-100">
                <span className="block h-full rounded-full bg-accent-600" style={{ width: `${(row.home / max) * 100}%` }} />
              </span>
              <span className="h-2 overflow-hidden rounded-full bg-ink-100">
                <span className="block h-full rounded-full bg-verify-600" style={{ width: `${(row.away / max) * 100}%` }} />
              </span>
            </div>
          ))}
        </div>
        <p className="text-[10px] leading-relaxed text-ink-500">Bar lengths are scaled to the highest probability in this match.</p>
      </CardBody>
    </Card>
  );
}

function MatchOverview({
  prediction,
  homeName,
  awayName,
}: {
  prediction: MatchPrediction;
  homeName: string;
  awayName: string;
}) {
  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="space-y-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              { label: homeName, value: prediction.outcomes.home },
              { label: "Draw", value: prediction.outcomes.draw },
              { label: awayName, value: prediction.outcomes.away },
            ].map((outcome) => (
              <div key={outcome.label} className="rounded-xl bg-ink-50 px-2 py-3">
                <p className="truncate text-[10px] text-ink-500">{outcome.label}</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-ink-900">{pct(outcome.value, 0)}</p>
              </div>
            ))}
          </div>
          <ProbabilityBar
            home={prediction.outcomes.home}
            draw={prediction.outcomes.draw}
            away={prediction.outcomes.away}
            homeLabel={homeName}
            awayLabel={awayName}
          />
          <div className="grid grid-cols-2 gap-2">
            <Metric label="Model confidence" value={pct(prediction.confidence, 0)} />
            <Metric label="Data quality" value={pct(prediction.dataQuality, 0)} />
          </div>
        </CardBody>
      </Card>
      <Card>
        <CardHead title="Model snapshot" hint="Computed from historical results available at the data cutoff." />
        <CardBody className="grid grid-cols-2 gap-3">
          <Metric label="Expected goals · home" value={number(prediction.expectedGoals.home)} />
          <Metric label="Expected goals · away" value={number(prediction.expectedGoals.away)} />
          <Metric label="Home Elo" value={Math.round(prediction.elo.home).toString()} />
          <Metric label="Away Elo" value={Math.round(prediction.elo.away).toString()} />
        </CardBody>
      </Card>
      <details className="group rounded-2xl border border-ink-100 bg-surface">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold text-ink-800 [&::-webkit-details-marker]:hidden">
          Most likely scorelines
          <Icon name="chevron" className="h-4 w-4 text-ink-500 transition-transform group-open:rotate-180" />
        </summary>
        <div className="flex flex-wrap gap-2 border-t border-ink-100 px-4 py-3">
          {prediction.topScores.slice(0, 6).map((score) => (
            <span key={score.score} className="rounded-full border border-ink-200 px-3 py-1.5 font-mono text-xs text-ink-800">
              {score.score} · {pct(score.probability)}
            </span>
          ))}
        </div>
      </details>
    </div>
  );
}

export default async function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = await getFixtureView(id);
  if (!view) notFound();

  const prediction = view.prediction;
  const homeName = view.homeTeam.name;
  const awayName = view.awayTeam.name;

  if (!prediction) {
    return (
      <div className="space-y-4">
        <Link href="/fixtures" className="inline-flex min-h-11 items-center gap-2 text-xs font-medium text-ink-500 hover:text-accent-600">
          ← Fixtures
        </Link>
        <Card>
          <CardBody className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-500">
              <span>{view.competition.name}</span>
              <span>·</span>
              <span>{view.competition.country}</span>
              <CoverageBadge level={view.competition.coverage.level} />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-ink-900">
                {homeName} <span className="font-normal text-ink-500">vs</span> {awayName}
              </h1>
              <p className="mt-1 text-xs text-ink-500">Kickoff {formatKickoff(view.fixture.kickoffAt)}</p>
            </div>
            <EmptyState
              title="Model output is unavailable"
              description="There are not yet 60 real historical matches for this competition. The live fixture is shown, but no probabilities or recommendations are inferred from insufficient data."
            />
          </CardBody>
        </Card>
      </div>
    );
  }

  const oddsMarkets = prediction.markets.filter((market) => market.observedOdds !== null);
  const predictionCards = prediction.markets;
  const homeForm = prediction.form.home.results.slice(0, 5).map((entry) => entry.result);
  const awayForm = prediction.form.away.results.slice(0, 5).map((entry) => entry.result);
  const content: Record<MatchCentreTab, React.ReactNode> = {
    Overview: <MatchOverview prediction={prediction} homeName={homeName} awayName={awayName} />,
    Statistics: (
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Card>
            <CardHead title="Expected goals" hint="Modelled scoring rates, not live shot statistics." />
            <CardBody className="space-y-3">
              {[
                { name: homeName, goals: prediction.expectedGoals.home },
                { name: awayName, goals: prediction.expectedGoals.away },
              ].map((team, index) => {
                const total = prediction.expectedGoals.home + prediction.expectedGoals.away;
                const share = total > 0 ? (team.goals / total) * 100 : 0;
                return (
                  <div key={team.name}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate text-ink-600">{team.name}</span>
                      <span className="font-mono font-semibold text-ink-900">{number(team.goals)}</span>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink-100">
                      <div
                        className={`h-full rounded-full ${index === 0 ? "bg-accent-600" : "bg-verify-600"}`}
                        style={{ width: `${share}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </CardBody>
          </Card>
          <Card>
            <CardHead title="Recent form" hint="Latest results in this competition, recency weighted by the model." />
            <CardBody className="space-y-4">
              {[
                { name: homeName, form: prediction.form.home, results: homeForm },
                { name: awayName, form: prediction.form.away, results: awayForm },
              ].map((team) => (
                <div key={team.name} className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-ink-800">{team.name}</span>
                    <FormPills results={team.results} />
                  </div>
                  <p className="text-[10px] text-ink-500">
                    {team.form.matches} matches · {number(team.form.weightedPointsPerGame, 2)} weighted points/game
                  </p>
                </div>
              ))}
            </CardBody>
          </Card>
        </div>
        <DistributionBars prediction={prediction} />
        <Card>
          <CardHead title="Scoreline probability matrix" hint="Joint distribution; rows are home goals and columns are away goals." />
          <CardBody><ScorelineHeatmap matrix={prediction.matrix.probabilities} /></CardBody>
        </Card>
      </div>
    ),
    Odds: (
      <div className="space-y-4">
        {oddsMarkets.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {oddsMarkets.map((market) => (
              <article key={`${market.market}-${market.selection}-${market.line ?? "na"}`} className="rounded-xl border border-ink-100 bg-surface p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[10px] text-ink-500">{market.marketName}</p>
                    <p className="mt-1 text-sm font-semibold text-ink-900">{market.selectionLabel}</p>
                  </div>
                  <p className="font-mono text-lg font-bold tabular-nums text-accent-600">{odds(market.observedOdds)}</p>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-ink-100 pt-3 text-[11px]">
                  <span className="text-ink-500">{market.bookmaker ?? market.oddsSource ?? "Price provider"}</span>
                  <span className="text-ink-500">
                    {market.oddsCapturedAt ? `Captured ${formatKickoff(market.oddsCapturedAt)}` : "Capture time unavailable"}
                  </span>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState
            title="No verified odds are available"
            description="Prices are shown only when a live provider supplied a usable quote for this fixture."
          />
        )}
        <EmptyState
          title="Odds movement history unavailable"
          description="The current snapshot contains the latest captured price, not a time series. A movement chart will appear only when historical price points are stored."
        />
      </div>
    ),
    Predictions: (
      <div className="space-y-3">
        {predictionCards.length > 0 ? (
          predictionCards.map((market) => (
            <MarketPredictionCard key={`${market.market}-${market.selection}-${market.line ?? "na"}`} market={market} />
          ))
        ) : (
          <EmptyState title="No modelled markets" description="No market probability is available for this fixture." />
        )}
      </div>
    ),
    Insights: (
      <div className="space-y-4">
        <AnalysisPanel fixtureId={view.fixture.id} />
        {prediction.unsupported.length > 0 ? (
          <Card>
            <CardHead title="Markets not modelled" hint="Not inferred from goals-only data." />
            <CardBody className="space-y-2">
              {prediction.unsupported.map((market) => (
                <div key={market.key} className="rounded-xl border border-ink-100 bg-ink-50 px-3 py-2.5">
                  <p className="text-xs font-semibold text-ink-800">{market.name}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-ink-500">{market.reason}</p>
                </div>
              ))}
            </CardBody>
          </Card>
        ) : null}
        <Card>
          <CardHead title="Model audit" hint="What was used and when the snapshot was cut." />
          <CardBody className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Metric label="Model version" value={prediction.modelVersion} />
              <Metric label="Price age" value={formatAge(prediction.markets.find((market) => market.oddsAgeMinutes !== null)?.oddsAgeMinutes ?? null)} />
            </div>
            <p className="text-[11px] text-ink-500">
              Data cutoff {formatKickoff(prediction.dataCutoffAt)} ·{" "}
              {String((prediction.featureSnapshot as { sample?: { matchesUsed?: number } }).sample?.matchesUsed ?? 0)} historical matches used
            </p>
            <WarningList warnings={prediction.warnings} />
          </CardBody>
        </Card>
      </div>
    ),
  };

  return (
    <div className="space-y-4">
      <Link href="/fixtures" className="inline-flex min-h-11 items-center gap-2 text-xs font-medium text-ink-500 hover:text-accent-600">
        ← Fixtures
      </Link>
      <Card>
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-500">
                <span>{view.competition.name}</span>
                <span>·</span>
                <span>{view.competition.country}</span>
                <CoverageBadge level={view.competition.coverage.level} />
              </div>
              <h1 className="mt-2 text-xl font-bold tracking-tight text-ink-900 sm:text-2xl">
                {homeName} <span className="font-normal text-ink-500">vs</span> {awayName}
              </h1>
              <p className="mt-1 text-xs text-ink-500">Kickoff {formatKickoff(view.fixture.kickoffAt)}</p>
            </div>
            <div className="rounded-xl border border-ink-100 bg-ink-50 px-3 py-2">
              <p className="text-[10px] text-ink-500">Data quality</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-ink-900">{pct(prediction.dataQuality, 0)}</p>
            </div>
          </div>
          <MatchCentreTabs content={content} />
        </CardBody>
      </Card>
      <p className="px-1 text-[10px] leading-relaxed text-ink-500">
        Probabilities are estimates, not guarantees. Only supported markets are modelled; unavailable data is not inferred.
      </p>
    </div>
  );
}
