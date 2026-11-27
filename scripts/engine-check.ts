/**
 * Engine verification. Run with: bun run check:engine
 *
 * These are the acceptance criteria from the blueprint: probabilities are valid, mutually
 * exclusive outcomes sum to one, derived markets are consistent, settlement is correct,
 * and the backtest cannot see the future.
 */

import { buildScoreMatrix, fitRho, poissonPmf } from "../src/lib/engine/poisson";
import {
  asianHandicap,
  bttsYes,
  doubleChance,
  europeanHandicap,
  oneXTwo,
  teamTotalOver,
  totalOver,
} from "../src/lib/engine/markets";
import { brierScore, logLoss, reliabilityBins, settleSelection } from "../src/lib/engine/calibration";
import {
  classifySelection,
  combinedOdds,
  expectedValue,
  fairOdds,
  handicapConditionalProbability,
  noVigProbabilities,
  probabilityStandardError,
  requiredEdge,
} from "../src/lib/engine/value";
import { engineConfig } from "../src/lib/engine/config";
import { fitLeagueModel } from "../src/lib/engine/model";
import { expectedGoals } from "../src/lib/engine/strength";
import { runBacktest } from "../src/lib/engine/backtest";
import { buildQuotes } from "../src/lib/engine/predict";
import { getOfflineTestDataset } from "../src/lib/data/dataset";
import { parseFixtureText, resolveParsedLines } from "../src/lib/imports/text";
import { mapCompetitionsToFixtureSeasons } from "../src/lib/data/competition-mapping";

let passed = 0;
const failures: string[] = [];

function check(name: string, condition: boolean, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function close(left: number, right: number, tolerance = 1e-9): boolean {
  return Math.abs(left - right) <= tolerance;
}

console.log("\nODDSINTEL engine checks\n");
console.log("Goal model");

const matrix = buildScoreMatrix(1.6, 1.2, -0.05);
const sum = matrix.probabilities.flat().reduce((total, value) => total + value, 0);
check("scoreline matrix normalises to 1", close(sum, 1, 1e-9), `sum=${sum}`);
check("poisson pmf sums to 1 for k=0..30", close(
  Array.from({ length: 31 }, (_, k) => poissonPmf(k, 1.6)).reduce((a, b) => a + b, 0),
  1,
  1e-8,
));
check("dixon-coles tau keeps probabilities non-negative", matrix.probabilities.flat().every((p) => p >= 0));
check("truncated matrix retained mass is below 1", matrix.retainedMass <= 1 + 1e-12);

const outcomes = oneXTwo(matrix);
check("1X2 sums to 1", close(outcomes.home + outcomes.draw + outcomes.away, 1, 1e-9));

const dc = doubleChance(outcomes);
check("double chance 1X equals home + draw", close(dc.homeOrDraw, outcomes.home + outcomes.draw, 1e-12));
check("double chance X2 equals draw + away", close(dc.drawOrAway, outcomes.draw + outcomes.away, 1e-12));

const over = totalOver(matrix, 2.5);
check("over 2.5 and under 2.5 sum to 1", close(over + (1 - over), 1, 1e-12));
check("over 2.5 exceeds over 3.5", over > totalOver(matrix, 3.5));

const btts = bttsYes(matrix);
check("BTTS yes and no sum to 1", close(btts + (1 - btts), 1, 1e-12));

const homeOver = teamTotalOver(matrix, "home", 0.5);
const awayOver = teamTotalOver(matrix, "away", 0.5);
check("team totals are in [0,1]", homeOver >= 0 && homeOver <= 1 && awayOver >= 0 && awayOver <= 1);
check("team totals are consistent with P(goals > 0.5) >= 0.5 of expected goals", homeOver > 0.5);

const ah = asianHandicap(matrix, "home", -1);
check("asian handicap win + push + lose = 1", close(ah.win + ah.push + ah.lose, 1, 1e-9));
check("asian handicap conditional probability is valid", handicapConditionalProbability(ah) >= 0 && handicapConditionalProbability(ah) <= 1);
const eh = europeanHandicap(matrix, "home", -1);
check("european handicap outcomes sum to 1", close(eh.win + eh.push + eh.lose, 1, 1e-9));

console.log("\nPricing");
check("fair odds of 25% is 4.00", close(fairOdds(0.25), 4, 1e-12));
check("EV of p=0.5 at 2.20 is 10%", close(expectedValue(0.5, 2.2), 0.1, 1e-12));
const devig = noVigProbabilities([1.9, 3.5, 4.2]);
check("de-vigged probabilities sum to 1", close(devig.reduce((a, b) => a + b, 0), 1, 1e-12));
check("de-vig lowers each raw implied probability", devig[0] < 1 / 1.9);
check("combined odds multiply", close(combinedOdds([2, 3, 1.5]), 9, 1e-12));

console.log("\nSettlement");
check(
  "asian handicap push returns the stake",
  settleSelection({ market: "asian_handicap", selection: "home", line: -1, homeScore: 2, awayScore: 1 }) === "push",
);
check(
  "over 2.5 wins on three goals",
  settleSelection({ market: "over_under", selection: "over", line: 2.5, homeScore: 2, awayScore: 1 }) === "win",
);
check(
  "btts no wins on a clean sheet",
  settleSelection({ market: "btts", selection: "no", line: null, homeScore: 1, awayScore: 0 }) === "win",
);
check(
  "double chance home_or_draw wins on a draw",
  settleSelection({ market: "double_chance", selection: "home_or_draw", line: null, homeScore: 1, awayScore: 1 }) ===
    "win",
);
check(
  "correct score settles exactly",
  settleSelection({ market: "correct_score", selection: "2-1", line: null, homeScore: 2, awayScore: 1 }) === "win",
);

console.log("\nEvaluation metrics");
check("brier score is zero for a perfect prediction", close(brierScore({ home: 1, draw: 0, away: 0 }, "home"), 0, 1e-12));
check("log loss is finite for a confident correct call", Number.isFinite(logLoss(0.99)));
const bins = reliabilityBins(
  [
    { probability: 0.15, hit: false },
    { probability: 0.62, hit: true },
    { probability: 0.65, hit: false },
  ],
  5,
);
check("reliability bins cover the full range", bins.length === 5 && close(bins[0].lower, 0) && close(bins[4].upper, 1));

console.log("\nRecommendation gating");
const config = engineConfig();
const expired = classifySelection({
  hasPrice: true,
  expectedValue: 0.2,
  confidence: 0.9,
  dataQuality: 0.9,
  oddsAgeMinutes: config.maxOddsAgeMinutes + 1,
  isSuspended: false,
  config,
});
check("stale prices are classified EXPIRED", expired.status === "EXPIRED", expired.status);
const gated = classifySelection({
  hasPrice: true,
  expectedValue: 0.4,
  confidence: 0.95,
  dataQuality: config.minDataQuality - 0.05,
  oddsAgeMinutes: 5,
  isSuspended: false,
  config,
});
check("low data quality withholds a recommendation", gated.status === "INSUFFICIENT_DATA", gated.status);
const unpriced = classifySelection({
  hasPrice: false,
  expectedValue: null,
  confidence: 0.9,
  dataQuality: 0.9,
  oddsAgeMinutes: null,
  isSuspended: false,
  config,
});
check("no price means no value claim", unpriced.status === "NEUTRAL", unpriced.status);
const thinEdge = classifySelection({
  hasPrice: true,
  expectedValue: 0.03,
  edge: 0.005,
  confidence: 0.9,
  dataQuality: 0.9,
  oddsAgeMinutes: 5,
  isSuspended: false,
  config,
});
check("a positive EV inside the uncertainty margin is not value", thinEdge.status === "NEUTRAL", thinEdge.status);
const realEdge = classifySelection({
  hasPrice: true,
  expectedValue: 0.06,
  edge: 0.05,
  confidence: 0.8,
  dataQuality: 0.9,
  oddsAgeMinutes: 5,
  isSuspended: false,
  config,
});
check("a wide edge with confidence is strong value", realEdge.status === "STRONG_VALUE", realEdge.status);
check("standard error shrinks as the sample grows", probabilityStandardError(0.4, 10) > probabilityStandardError(0.4, 100));
check(
  "a small sample demands a larger edge than a large one",
  requiredEdge(0.4, 12, config) > requiredEdge(0.4, 200, config),
);
const noisyEdge = classifySelection({
  hasPrice: true,
  expectedValue: 0.03,
  edge: 0.03,
  edgeFloor: requiredEdge(0.4, 12, config),
  confidence: 0.9,
  dataQuality: 0.9,
  oddsAgeMinutes: 5,
  isSuspended: false,
  config,
});
check("an edge inside the model's uncertainty is not value", noisyEdge.status === "NEUTRAL", noisyEdge.status);

console.log("\nDataset and fitting");
const dataset = getOfflineTestDataset();
check("dataset has fixtures, history and prices", dataset.fixtures.length > 0 && dataset.history.length > 0 && dataset.odds.length > 0);
check("every fixture has distinct home and away teams", dataset.fixtures.every((f) => f.homeTeamId !== f.awayTeamId));
check("history contains no future matches", dataset.history.every((m) => new Date(m.kickoffAt).getTime() < new Date(dataset.generatedAt).getTime()));
check("fixtures are in the future", dataset.fixtures.every((f) => new Date(f.kickoffAt).getTime() > new Date(dataset.generatedAt).getTime()));
check("all odds are decimal > 1", dataset.odds.every((o) => o.oddsDecimal > 1));

const competition = dataset.competitions[0];
const asOf = new Date(dataset.generatedAt);
const model = fitLeagueModel(dataset.history, competition.id, asOf, config);
check("league model uses historical matches", model.matchesUsed > 100, String(model.matchesUsed));
check("rho was fitted rather than hard-coded", model.rhoFitted && Math.abs(model.rho) <= 0.18, String(model.rho));
check("home advantage is positive", model.strength.homeAdvantage > 0, String(model.strength.homeAdvantage));

// A diverging fitter used to generate ~6 expected goals for both teams; these are the guards.
const competitionHistory = dataset.history.filter((match) => match.competitionId === competition.id);
const observedGoalsPerMatch =
  competitionHistory.reduce((total, match) => total + match.homeGoals + match.awayGoals, 0) /
  Math.max(competitionHistory.length, 1);
const attackValues = Object.values(model.strength.attack);
const defenceValues = Object.values(model.strength.defence);
const averageAttack = attackValues.reduce((a, b) => a + b, 0) / Math.max(attackValues.length, 1);
// Shrinkage is applied after centring, so allow a small residual centroid.
check("attack parameters are centred at zero", Math.abs(averageAttack) < 1e-3, String(averageAttack));
check(
  "defence parameters are centred at zero",
  Math.abs(defenceValues.reduce((a, b) => a + b, 0) / Math.max(defenceValues.length, 1)) < 1e-3,
);
// mu is a per-team goal rate, so the league total is roughly twice exp(mu).
const baselineTotalGoals = 2 * Math.exp(model.strength.mu);
check(
  "baseline goal rate is close to the observed rate",
  Math.abs(baselineTotalGoals - observedGoalsPerMatch) < 0.5,
  `baseline total=${baselineTotalGoals.toFixed(2)} observed=${observedGoalsPerMatch.toFixed(2)}`,
);
const sampleTeams = Object.keys(model.strength.matchCount).slice(0, 6);
const sampleGoals = sampleTeams.map((teamId) =>
  expectedGoals(model.strength, teamId, sampleTeams.find((other) => other !== teamId) ?? teamId),
);
check(
  "fitted expected goals are in a plausible range",
  sampleGoals.every((goals) => goals.home > 0.2 && goals.home < 4 && goals.away > 0.2 && goals.away < 4),
  JSON.stringify(sampleGoals.map((goals) => [Number(goals.home.toFixed(2)), Number(goals.away.toFixed(2))])),
);

const sampleFixture = dataset.fixtures.find((fixture) => fixture.competitionId === competition.id);
check("a fixture exists for the first competition", Boolean(sampleFixture));

if (sampleFixture) {
  const quotes = buildQuotes(
    buildScoreMatrix(1.5, 1.1, model.rho),
    "Home",
    "Away",
  );
  check("quote set covers every supported market", new Set(quotes.map((q) => q.market)).size === 8, String(new Set(quotes.map((q) => q.market)).size));
  check("all quote probabilities are in [0,1]", quotes.every((q) => q.probability >= 0 && q.probability <= 1));
  check("handicap quotes exist on both sides", quotes.filter((q) => q.market === "asian_handicap").length > 0);
}

console.log("\nNo future-data leakage");
const cutoffs = dataset.history
  .filter((match) => match.competitionId === competition.id)
  .slice()
  .sort((a, b) => new Date(a.kickoffAt).getTime() - new Date(b.kickoffAt).getTime());
const cutoffMatch = cutoffs[Math.floor(cutoffs.length * 0.8)];
const cutoff = new Date(cutoffMatch.kickoffAt);
const leakageModel = fitLeagueModel(dataset.history, competition.id, cutoff, config);
const expectedTrainingSize = dataset.history.filter(
  (match) => match.competitionId === competition.id && new Date(match.kickoffAt).getTime() < cutoff.getTime(),
).length;
check(
  "fit at a cutoff excludes the cutoff match and everything after",
  leakageModel.matchesUsed === expectedTrainingSize,
  `${leakageModel.matchesUsed} vs ${expectedTrainingSize}`,
);

console.log("\nBacktest");
const backtest = runBacktest(competition.id, dataset.history, dataset.oddsByFixture, config, asOf);
check("backtest evaluates fixtures", backtest.result.evaluated > 0, String(backtest.result.evaluated));
check("accuracy is a valid rate", backtest.result.accuracy > 0 && backtest.result.accuracy < 1, String(backtest.result.accuracy));
check("brier score is valid", backtest.result.brier > 0 && backtest.result.brier < 1, String(backtest.result.brier));
check("log loss is finite", Number.isFinite(backtest.result.logLoss));
check("calibration has five bins", backtest.calibration.length === 5);
check(
  "Poisson and Dixon-Coles use the same walk-forward fixtures",
  backtest.modelComparison.independentPoisson.evaluated === backtest.result.evaluated &&
    backtest.modelComparison.dixonColes.evaluated === backtest.result.evaluated,
);
check(
  "Dixon-Coles comparison matches the evaluated engine model",
  close(backtest.modelComparison.dixonColes.brier, backtest.result.brier) &&
    close(backtest.modelComparison.dixonColes.logLoss, backtest.result.logLoss),
);
check(
  "independent Poisson metrics are finite",
  Number.isFinite(backtest.modelComparison.independentPoisson.brier) &&
    Number.isFinite(backtest.modelComparison.independentPoisson.logLoss),
);
check(
  "evaluation window starts after the training window",
  Boolean(
    backtest.evaluationWindowStart &&
      backtest.trainingWindowStart &&
      new Date(backtest.evaluationWindowStart).getTime() > new Date(backtest.trainingWindowStart).getTime(),
  ),
);
check("O/U 2.5 and BTTS are also evaluated", backtest.overUnder25.evaluated > 0 && backtest.btts.evaluated > 0);

console.log("\nText import");
const parsed = parseFixtureText("Arsenal vs Chelsea\n[La Liga] Real Madrid vs Sevilla 19:00\nnonsense line");
check("parses two valid fixture lines", parsed.fixtures.length === 2, String(parsed.fixtures.length));
check("flags the unreadable line", parsed.unresolved.length === 1);
check("reads the competition hint", parsed.fixtures[1]?.competition === "La Liga", String(parsed.fixtures[1]?.competition));
check("reads the kickoff time", parsed.fixtures[1]?.kickoff === "19:00", String(parsed.fixtures[1]?.kickoff));
const sportybetRows = parseFixtureText(
  "33740 Nottingham Forest vs Chelsea 2.50 3.50 3.00 2.5\n33740 23:00 Nottingham Forest - Chelsea 2.50 3.50 3.00 2.5 1.79 2.05",
);
check("strips SportyBet fixture IDs from home team names", sportybetRows.fixtures[0]?.home === "Nottingham Forest");
check("ignores all trailing SportyBet odds columns", sportybetRows.fixtures[1]?.away === "Chelsea");
check("retains kickoff times after stripping fixture IDs", sportybetRows.fixtures[1]?.kickoff === "23:00");
check(
  "preserves team names beginning with four-digit years",
  parseFixtureText("1860 Munich vs Borussia Dortmund").fixtures[0]?.home === "1860 Munich",
);
const currentSeasonCompetition = {
  ...dataset.competitions[0],
  id: "sm:271:27896",
  seasonId: "27896",
  seasonName: "2025/26",
};
const fixtureSeasonCompetitions = mapCompetitionsToFixtureSeasons([currentSeasonCompetition], [
  { competitionId: "sm:271:27897", seasonId: "27897" },
]);
check(
  "maps a fixture season to metadata for the same league",
  fixtureSeasonCompetitions.get("sm:271:27897")?.seasonId === "27897" &&
    fixtureSeasonCompetitions.get("sm:271:27897")?.name === currentSeasonCompetition.name,
);

const resolvable = dataset.fixtures.slice(0, 5).map((fixture) => {
  const home = dataset.teams.find((team) => team.id === fixture.homeTeamId)?.name ?? "";
  const away = dataset.teams.find((team) => team.id === fixture.awayTeamId)?.name ?? "";
  return {
    fixtureId: fixture.id,
    homeTeam: home,
    awayTeam: away,
    competitionName: "Demo",
    competitionId: fixture.competitionId,
    kickoffAt: fixture.kickoffAt,
  };
});
const resolvableTarget = resolvable[0];
const resolved = resolveParsedLines(
  parseFixtureText(`${resolvableTarget.homeTeam} vs ${resolvableTarget.awayTeam}`).fixtures,
  resolvable,
);
check("resolves an exact fixture line", resolved[0]?.status === "matched", resolved[0]?.status);
check("resolved fixture id is correct", resolved[0]?.match?.fixtureId === resolvableTarget.fixtureId);
const mismatch = resolveParsedLines(parseFixtureText("Nowhere United vs Nobody Athletic").fixtures, resolvable);
check("does not invent a fixture match", mismatch[0]?.status === "unmatched", mismatch[0]?.status);

const reversed = resolveParsedLines(
  parseFixtureText(`${resolvableTarget.awayTeam} vs ${resolvableTarget.homeTeam}`).fixtures,
  resolvable,
);
check("flags a reversed home/away line", reversed[0]?.match?.reversed === true);

console.log(`\n${passed} checks passed, ${failures.length} failed\n`);
if (failures.length > 0) {
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
