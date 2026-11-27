/**
 * Chronological walk-forward backtest.
 *
 * For every evaluated fixture the model is refitted using only matches that kicked off
 * strictly earlier, then the prediction is scored against the actual result. This is the
 * only acceptable way to measure performance: no future data is ever in the training set.
 */

import type { HistoricalMatch, OddsSnapshot } from "@/lib/domain/types";
import type { EngineConfig } from "./config";
import { brierScore, logLoss, reliabilityBins, settledReturn, settleSelection } from "./calibration";
import { fitLeagueModel } from "./model";
import { buildScoreMatrix } from "./poisson";
import { bttsYes, oneXTwo, totalOver } from "./markets";
import { expectedGoals } from "./strength";
import { expectedValue } from "./value";

export interface BacktestFixture {
  match: HistoricalMatch;
  odds: OddsSnapshot[];
}

export interface BacktestMetrics {
  evaluated: number;
  accuracy: number;
  brier: number;
  logLoss: number;
  /** flat-stake ROI on selections the engine classified as value */
  roi: number;
  bets: number;
  wins: number;
}

export interface ModelMetrics {
  evaluated: number;
  accuracy: number;
  brier: number;
  logLoss: number;
}

export interface BacktestReport {
  competitionId: string;
  generatedAt: string;
  trainingWindowStart: string | null;
  evaluationWindowStart: string | null;
  minimumTrainingMatches: number;
  result: BacktestMetrics;
  overUnder25: BacktestMetrics;
  btts: BacktestMetrics;
  modelComparison: {
    independentPoisson: ModelMetrics;
    dixonColes: ModelMetrics;
  };
  calibration: ReturnType<typeof reliabilityBins>;
  draws: {
    predictedShare: number;
    observedShare: number;
  };
}

const EVALUATION_START_RATIO = 0.62;
const MINIMUM_TRAINING_MATCHES = 60;
const EVALUATION_LIMIT = 120;
const VALUE_THRESHOLD = 0.02;

interface Tally {
  evaluated: number;
  correct: number;
  brier: number;
  logLoss: number;
  stake: number;
  returned: number;
  bets: number;
  wins: number;
}

interface ModelTally {
  evaluated: number;
  correct: number;
  brier: number;
  logLoss: number;
}

type ResultProbabilities = { home: number; draw: number; away: number };
type ResultSelection = keyof ResultProbabilities;

function emptyTally(): Tally {
  return { evaluated: 0, correct: 0, brier: 0, logLoss: 0, stake: 0, returned: 0, bets: 0, wins: 0 };
}

function emptyModelTally(): ModelTally {
  return { evaluated: 0, correct: 0, brier: 0, logLoss: 0 };
}

function toMetrics(tally: Tally): BacktestMetrics {
  return {
    evaluated: tally.evaluated,
    accuracy: tally.evaluated === 0 ? 0 : tally.correct / tally.evaluated,
    brier: tally.evaluated === 0 ? 0 : tally.brier / tally.evaluated,
    logLoss: tally.evaluated === 0 ? 0 : tally.logLoss / tally.evaluated,
    roi: tally.stake === 0 ? 0 : (tally.returned - tally.stake) / tally.stake,
    bets: tally.bets,
    wins: tally.wins,
  };
}

function addModelResult(
  tally: ModelTally,
  probabilities: ResultProbabilities,
  actual: ResultSelection,
): void {
  const predicted = Object.entries(probabilities).sort((left, right) => right[1] - left[1])[0][0];
  tally.evaluated += 1;
  if (predicted === actual) tally.correct += 1;
  tally.brier += brierScore({ ...probabilities }, actual);
  tally.logLoss += logLoss(probabilities[actual]);
}

function toModelMetrics(tally: ModelTally): ModelMetrics {
  return {
    evaluated: tally.evaluated,
    accuracy: tally.evaluated === 0 ? 0 : tally.correct / tally.evaluated,
    brier: tally.evaluated === 0 ? 0 : tally.brier / tally.evaluated,
    logLoss: tally.evaluated === 0 ? 0 : tally.logLoss / tally.evaluated,
  };
}

export function runBacktest(
  competitionId: string,
  history: HistoricalMatch[],
  oddsByFixture: Map<string, OddsSnapshot[]>,
  config: EngineConfig,
  now: Date,
): BacktestReport {
  const inScope = history
    .filter((match) => match.competitionId === competitionId)
    .slice()
    .sort((left, right) => new Date(left.kickoffAt).getTime() - new Date(right.kickoffAt).getTime());

  const evaluationStart = Math.floor(inScope.length * EVALUATION_START_RATIO);
  const evaluated = inScope.slice(Math.max(evaluationStart, MINIMUM_TRAINING_MATCHES)).slice(-EVALUATION_LIMIT);

  const resultTally = emptyTally();
  const overUnderTally = emptyTally();
  const bttsTally = emptyTally();
  const poissonTally = emptyModelTally();
  const dixonColesTally = emptyModelTally();
  const calibrationSamples: { probability: number; hit: boolean }[] = [];
  let drawSharePredicted = 0;

  for (const match of evaluated) {
    const cutoff = new Date(match.kickoffAt);
    const training = history.filter(
      (candidate) =>
        candidate.competitionId === competitionId &&
        new Date(candidate.kickoffAt).getTime() < cutoff.getTime(),
    );
    if (training.length < MINIMUM_TRAINING_MATCHES) continue;

    const model = fitLeagueModel(training, competitionId, cutoff, config);
    const goals = expectedGoals(model.strength, match.homeTeamId, match.awayTeamId);
    const matrix = buildScoreMatrix(goals.home, goals.away, model.rho, config.maxGoals);
    const poissonMatrix = buildScoreMatrix(goals.home, goals.away, 0, config.maxGoals);

    const outcomes = oneXTwo(matrix);
    const outcomesBySelection: ResultProbabilities = {
      home: outcomes.home,
      draw: outcomes.draw,
      away: outcomes.away,
    };
    const actual = match.homeGoals > match.awayGoals ? "home" : match.homeGoals === match.awayGoals ? "draw" : "away";
    const poissonOutcomes = oneXTwo(poissonMatrix);
    addModelResult(poissonTally, poissonOutcomes, actual);
    addModelResult(dixonColesTally, outcomesBySelection, actual);
    const predicted = Object.entries(outcomesBySelection).sort((left, right) => right[1] - left[1])[0][0];

    resultTally.evaluated += 1;
    if (predicted === actual) resultTally.correct += 1;
    resultTally.brier += brierScore(outcomesBySelection, actual);
    resultTally.logLoss += logLoss(outcomesBySelection[actual]);
    drawSharePredicted += outcomes.draw;

    calibrationSamples.push({
      probability: outcomesBySelection[actual],
      hit: true,
    });
    for (const [selection, probability] of Object.entries(outcomesBySelection)) {
      if (selection !== actual) calibrationSamples.push({ probability, hit: false });
    }

    // Flat-stake ROI for 1X2 selections that cleared the value threshold.
    const fixtureOdds = oddsByFixture.get(match.id) ?? [];
    if (fixtureOdds.length > 0) {
      const best: Record<string, number> = {};
      for (const snapshot of fixtureOdds) {
        if (snapshot.market !== "1x2") continue;
        best[snapshot.selection] = Math.max(best[snapshot.selection] ?? 0, snapshot.oddsDecimal);
      }
      for (const [selection, probability] of Object.entries(outcomesBySelection)) {
        const price = best[selection];
        if (!price) continue;
        if (expectedValue(probability, price) < VALUE_THRESHOLD) continue;
        const settlement = settleSelection({
          market: "1x2",
          selection,
          line: null,
          homeScore: match.homeGoals,
          awayScore: match.awayGoals,
        });
        resultTally.bets += 1;
        resultTally.stake += 1;
        resultTally.returned += settledReturn(settlement, price);
        if (settlement === "win") resultTally.wins += 1;
      }
    }

    // Over/Under 2.5
    const over = totalOver(matrix, 2.5);
    const actualTotal = match.homeGoals + match.awayGoals;
    const totalHit = actualTotal > 2.5;
    overUnderTally.evaluated += 1;
    overUnderTally.brier += brierScore({ over, under: 1 - over }, totalHit ? "over" : "under");
    overUnderTally.logLoss += logLoss(totalHit ? over : 1 - over);
    if ((over >= 0.5) === totalHit) overUnderTally.correct += 1;

    // BTTS
    const btts = bttsYes(matrix);
    const bothScored = match.homeGoals > 0 && match.awayGoals > 0;
    bttsTally.evaluated += 1;
    bttsTally.brier += brierScore({ yes: btts, no: 1 - btts }, bothScored ? "yes" : "no");
    bttsTally.logLoss += logLoss(bothScored ? btts : 1 - btts);
    if ((btts >= 0.5) === bothScored) bttsTally.correct += 1;
  }

  const sortedForWindow = evaluated.length > 0 ? evaluated : [];

  return {
    competitionId,
    generatedAt: now.toISOString(),
    trainingWindowStart: inScope.length > 0 ? inScope[0].kickoffAt : null,
    evaluationWindowStart: sortedForWindow.length > 0 ? sortedForWindow[0].kickoffAt : null,
    minimumTrainingMatches: MINIMUM_TRAINING_MATCHES,
    result: toMetrics(resultTally),
    overUnder25: toMetrics(overUnderTally),
    btts: toMetrics(bttsTally),
    modelComparison: {
      independentPoisson: toModelMetrics(poissonTally),
      dixonColes: toModelMetrics(dixonColesTally),
    },
    calibration: reliabilityBins(calibrationSamples, 5),
    draws: {
      predictedShare: resultTally.evaluated === 0 ? 0 : drawSharePredicted / resultTally.evaluated,
      observedShare:
        resultTally.evaluated === 0
          ? 0
          : evaluated.filter((match) => match.homeGoals === match.awayGoals).length / Math.max(evaluated.length, 1),
    },
  };
}
