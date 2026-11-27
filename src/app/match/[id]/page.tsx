import Link from "next/link";
import { notFound } from "next/navigation";
import { getFixtureView } from "@/lib/data/store";
import type { MarketPrediction } from "@/lib/engine/predict";
import { AnalysisPanel } from "@/components/analysis-panel";
import {
  Card,
  CardBody,
  CardHead,
  CoverageBadge,
  FormPills,
  ProbabilityBar,
  ScorelineHeatmap,
  StatusBadge,
  WarningList,
} from "@/components/ui";
import { formatAge, formatKickoff, number, odds, pct, signedPct } from "@/lib/format";

export const dynamic = "force-dynamic";

function MarketTable({ rows }: { rows: MarketPrediction[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[780px] text-left text-xs">
        <thead className="text-[10px] uppercase tracking-[0.12em] text-ink-500">
          <tr className="border-b border-ink-900/10">
            <th className="py-2 pr-3 font-medium">Selection</th>
            <th className="px-3 py-2 text-right font-medium">Model</th>
            <th className="px-3 py-2 text-right font-medium">Fair</th>
            <th className="px-3 py-2 text-right font-medium">Price</th>
            <th className="px-3 py-2 text-right font-medium">Implied</th>
            <th className="px-3 py-2 text-right font-medium">Edge</th>
            <th className="px-3 py-2 text-right font-medium">EV</th>
            <th className="px-3 py-2 text-right font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((market) => (
            <tr
              key={`${market.market}-${market.selection}-${market.line ?? "na"}`}
              className="border-b border-ink-900/[0.08] last:border-0"
            >
              <td className="py-2.5 pr-3">
                <p className="text-ink-900">{market.selectionLabel}</p>
                <p className="text-[10px] text-ink-500">
                  {market.marketName}
                  {market.bookmaker ? ` · ${market.bookmaker}` : ""}
                  {market.devigApplied ? " · de-vigged" : ""}
                </p>
              </td>
              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-800">{pct(market.probability)}</td>
              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-600">{odds(market.fairOdds)}</td>
              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-900">{odds(market.observedOdds)}</td>
              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-600">
                {pct(market.impliedProbability)}
              </td>
              <td
                className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                  (market.edge ?? 0) > 0 ? "text-verify-700" : "text-ink-600"
                }`}
              >
                {signedPct(market.edge)}
              </td>
              <td
                className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                  (market.expectedValue ?? 0) > 0.02
                    ? "text-verify-700"
                    : (market.expectedValue ?? 0) < -0.02
                      ? "text-alert-600"
                      : "text-ink-600"
                }`}
              >
                {signedPct(market.expectedValue)}
              </td>
              <td className="px-3 py-2.5 text-right">
                <StatusBadge status={market.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = await getFixtureView(id);
  if (!view) notFound();

  if (!view.prediction) {
    return (
      <div className="space-y-6">
        <Link href="/fixtures" className="text-xs text-ink-600 hover:text-verify-700">
          ← Fixtures
        </Link>
        <Card>
          <CardBody className="space-y-3">
            <p className="text-[11px] text-ink-500">
              {view.competition.name} · {view.competition.country} · {formatKickoff(view.fixture.kickoffAt)}
            </p>
            <h1 className="text-xl font-semibold tracking-tight">
              {view.homeTeam.name} <span className="font-normal text-ink-500">vs</span> {view.awayTeam.name}
            </h1>
            <div className="rounded-lg border border-caution-500/20 bg-caution-500/[0.05] px-4 py-3 text-xs leading-relaxed text-caution-700">
              Model output is withheld until at least 60 real historical matches are available for this competition.
              The live fixture is shown, but no probabilities or recommendations are inferred from insufficient data.
            </div>
          </CardBody>
        </Card>
      </div>
    );
  }

  const prediction = view.prediction;
  const primary = prediction.markets.filter(
    (market) =>
      ["1x2", "double_chance", "btts"].includes(market.market) ||
      (market.market === "over_under" && market.line === 2.5),
  );
  const secondaryGroups = ["over_under", "team_totals", "correct_score", "asian_handicap", "european_handicap"]
    .map((key) => ({
      key,
      rows: prediction.markets.filter((market) => market.market === key && !(key === "over_under" && market.line === 2.5)),
    }))
    .filter((group) => group.rows.length > 0);

  const outcomeRows = {
    home: prediction.markets.find((market) => market.market === "1x2" && market.selection === "home"),
    draw: prediction.markets.find((market) => market.market === "1x2" && market.selection === "draw"),
    away: prediction.markets.find((market) => market.market === "1x2" && market.selection === "away"),
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 text-xs">
        <Link href="/fixtures" className="text-ink-600 hover:text-verify-700">
          ← Fixtures
        </Link>
        <span className="font-mono text-[10px] text-ink-500">
          {prediction.modelVersion} · data cutoff {formatKickoff(prediction.dataCutoffAt)}
        </span>
      </div>

      <Card>
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-500">
                <span>{view.competition.name}</span>
                <span>·</span>
                <span>{view.competition.country}</span>
                <CoverageBadge level={view.competition.coverage.level} />
              </div>
              <h1 className="mt-2 text-xl font-semibold tracking-tight md:text-2xl">
                {view.homeTeam.name} <span className="font-normal text-ink-500">vs</span> {view.awayTeam.name}
              </h1>
              <p className="mt-1 font-mono text-[11px] text-ink-500">
                Kickoff {formatKickoff(view.fixture.kickoffAt)} · EAT (UTC+3)
              </p>
            </div>
            <div className="grid grid-cols-2 gap-4 text-right">
              <div>
                <p className="text-[10px] uppercase tracking-[0.14em] text-ink-500">Data quality</p>
                <p className="mt-1 font-mono text-lg tabular-nums text-ink-900">{pct(prediction.dataQuality, 0)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-[0.14em] text-ink-500">Confidence</p>
                <p className="mt-1 font-mono text-lg tabular-nums text-ink-900">{pct(prediction.confidence, 0)}</p>
              </div>
            </div>
          </div>

          <ProbabilityBar
            home={prediction.outcomes.home}
            draw={prediction.outcomes.draw}
            away={prediction.outcomes.away}
            homeLabel={view.homeTeam.name}
            awayLabel={view.awayTeam.name}
          />

          <div className="grid gap-3 sm:grid-cols-3">
            {(
              [
                { key: "home", label: view.homeTeam.name, row: outcomeRows.home },
                { key: "draw", label: "Draw", row: outcomeRows.draw },
                { key: "away", label: view.awayTeam.name, row: outcomeRows.away },
              ] as const
            ).map((entry) => (
              <div key={entry.key} className="rounded-md border border-ink-900/10 bg-ink-50 px-4 py-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-xs text-ink-700">{entry.label}</p>
                  <p className="font-mono text-sm tabular-nums text-ink-900">
                    {pct(entry.row?.probability ?? 0)}
                  </p>
                </div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <p className="font-mono text-[11px] text-ink-500">
                    price {odds(entry.row?.observedOdds)} · fair {odds(entry.row?.fairOdds)}
                  </p>
                  {entry.row ? <StatusBadge status={entry.row.status} /> : null}
                </div>
              </div>
            ))}
          </div>
        </CardBody>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHead title="Expected goals" hint="Poisson means from the fitted attack/defence model." />
          <CardBody className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-ink-500">{view.homeTeam.name}</span>
              <span className="font-mono text-ink-900">{number(prediction.expectedGoals.home, 2)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-500">{view.awayTeam.name}</span>
              <span className="font-mono text-ink-900">{number(prediction.expectedGoals.away, 2)}</span>
            </div>
            <div className="flex justify-between border-t border-ink-900/10 pt-2">
              <span className="text-ink-500">Total goals</span>
              <span className="font-mono text-ink-700">
                {number(prediction.expectedGoals.home + prediction.expectedGoals.away, 2)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-500">Dixon-Coles rho</span>
              <span className="font-mono text-ink-700">{prediction.matrix.rho.toFixed(3)}</span>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHead title="Elo strength" hint="Separate strength indicator, updated after each settled match." />
          <CardBody className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-ink-500">{view.homeTeam.name}</span>
              <span className="font-mono text-ink-900">{Math.round(prediction.elo.home)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-500">{view.awayTeam.name}</span>
              <span className="font-mono text-ink-900">{Math.round(prediction.elo.away)}</span>
            </div>
            <div className="flex justify-between border-t border-ink-900/10 pt-2">
              <span className="text-ink-500">Expected home score</span>
              <span className="font-mono text-ink-700">{pct(prediction.elo.expectedHomeScore)}</span>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHead title="Recency-weighted form" hint="Half-life decayed; recent matches weigh more." />
          <CardBody className="space-y-3 text-xs">
            {(
              [
                { name: view.homeTeam.name, form: prediction.form.home },
                { name: view.awayTeam.name, form: prediction.form.away },
              ] as const
            ).map((entry) => (
              <div key={entry.name} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-ink-700">{entry.name}</span>
                  <FormPills results={entry.form.results.slice(0, 5).map((result) => result.result)} />
                </div>
                <p className="font-mono text-[10px] text-ink-500">
                  {entry.form.matches} matches · {number(entry.form.weightedPointsPerGame, 2)} wPPG ·{" "}
                  {number(entry.form.weightedGoalsFor, 2)} gf / {number(entry.form.weightedGoalsAgainst, 2)} ga
                </p>
              </div>
            ))}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHead
          title="Market intelligence"
          hint="Model probability versus the best available price. Edge is measured against the de-vigged implied probability where the full book is captured."
        />
        <CardBody>
          <MarketTable rows={primary} />

          <div className="mt-4 space-y-2">
            {secondaryGroups.map((group) => (
              <details key={group.key} className="rounded-md border border-ink-900/10 bg-ink-50 px-4 py-3">
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-xs text-ink-700">
                  <span>{group.rows[0]?.marketName}</span>
                  <span className="font-mono text-[10px] text-ink-500">
                    {group.rows.length} selections ·{" "}
                    {group.rows.filter((row) => row.status === "STRONG_VALUE" || row.status === "POTENTIAL_VALUE").length}{" "}
                    value
                  </span>
                </summary>
                <div className="mt-3">
                  <MarketTable rows={group.rows} />
                </div>
              </details>
            ))}
          </div>
        </CardBody>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHead title="Scoreline matrix" hint="Joint goal distribution after the Dixon-Coles correction." />
          <CardBody>
            <ScorelineHeatmap matrix={prediction.matrix.probabilities} />
            <div className="mt-4 space-y-2">
              <p className="text-[10px] uppercase tracking-[0.14em] text-ink-500">Most likely scorelines</p>
              <div className="flex flex-wrap gap-2">
                {prediction.topScores.slice(0, 6).map((score) => (
                  <span
                    key={score.score}
                    className="rounded-lg border border-ink-900/12 px-2.5 py-1 font-mono text-[11px] text-ink-700"
                  >
                    {score.score} · {pct(score.probability)}
                  </span>
                ))}
              </div>
            </div>
          </CardBody>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHead title="Not modelled" hint="Markets the engine refuses to price with a goal model alone." />
            <CardBody className="space-y-2">
              {prediction.unsupported.map((market) => (
                <div key={market.key} className="rounded-lg border border-ink-900/10 px-3 py-2">
                  <p className="text-xs text-ink-800">{market.name}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-ink-500">{market.reason}</p>
                </div>
              ))}
            </CardBody>
          </Card>

          <Card>
            <CardHead title="Audit trail" hint="What the model used, and what was missing." />
            <CardBody className="space-y-3">
              <div className="space-y-1 font-mono text-[11px] text-ink-600">
                <p>
                  odds snapshots: {String((prediction.featureSnapshot as { oddsSnapshots?: number }).oddsSnapshots ?? 0)}
                </p>
                <p>
                  matches used: {String((prediction.featureSnapshot as { sample?: { matchesUsed?: number } }).sample?.matchesUsed ?? 0)}
                </p>
                <p>rho fitted: {prediction.matrix.rho === 0 ? "no" : "yes"}</p>
                <p>
                  price age:{" "}
                  {formatAge(
                    prediction.markets.find((market) => market.oddsAgeMinutes !== null)?.oddsAgeMinutes ?? null,
                  )}
                </p>
              </div>
              <WarningList warnings={prediction.warnings} />
            </CardBody>
          </Card>
        </div>
      </div>

      <AnalysisPanel fixtureId={view.fixture.id} />
    </div>
  );
}
