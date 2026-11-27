/**
 * Prediction orchestration for a single fixture.
 *
 * Pipeline: features -> expected goals -> Dixon-Coles score matrix -> market derivation
 * -> price attachment (de-vig, freshness) -> value classification. Groq is not involved:
 * it only interprets the verified numbers produced here.
 */

import type {
  Competition,
  Fixture,
  FormSummary,
  HistoricalMatch,
  MarketDefinition,
  MarketKey,
  OddsSnapshot,
  RecommendationStatus,
} from "@/lib/domain/types";
import { SUPPORTED_MARKETS, UNMODELLED_MARKETS } from "@/lib/domain/types";
import type { EngineConfig } from "./config";
import { buildScoreMatrix, type ScoreMatrix } from "./poisson";
import {
  asianHandicap,
  bttsYes,
  correctScores,
  doubleChance,
  europeanHandicap,
  oneXTwo,
  teamTotalOver,
  totalOver,
} from "./markets";
import { buildForm, eloExpectedHomeScore, expectedGoals } from "./strength";
import type { LeagueModel } from "./model";
import {
  asianHandicapExpectedValue,
  blendWithMarket,
  classifySelection,
  confidenceScore,
  dataQualityScore,
  expectedValue as computeExpectedValue,
  fairOdds,
  handicapConditionalProbability,
  impliedProbability,
  noVigProbabilities,
  oddsAgeMinutes,
  requiredEdge,
} from "./value";

export interface MarketPrediction {
  market: MarketKey;
  marketName: string;
  category: MarketDefinition["category"];
  selection: string;
  selectionLabel: string;
  line: number | null;
  probability: number;
  modelProbability: number;
  fairOdds: number;
  observedOdds: number | null;
  bookmaker: string | null;
  impliedProbability: number | null;
  devigApplied: boolean;
  edge: number | null;
  /** edge that had to be cleared, based on the model's own uncertainty */
  requiredEdge: number;
  expectedValue: number | null;
  oddsCapturedAt: string | null;
  oddsAgeMinutes: number | null;
  oddsSource: string | null;
  oddsVerified: boolean;
  status: RecommendationStatus;
  confidence: number;
  notes: string[];
}

export interface MatchPrediction {
  fixtureId: string;
  competitionId: string;
  generatedAt: string;
  dataCutoffAt: string;
  modelVersion: string;
  matrix: ScoreMatrix;
  expectedGoals: { home: number; away: number };
  outcomes: { home: number; draw: number; away: number };
  elo: { home: number; away: number; expectedHomeScore: number };
  form: { home: FormSummary; away: FormSummary };
  topScores: { score: string; probability: number }[];
  confidence: number;
  dataQuality: number;
  markets: MarketPrediction[];
  unsupported: { key: string; name: string; reason: string }[];
  warnings: string[];
  featureSnapshot: Record<string, unknown>;
}

export interface PredictFixtureInput {
  fixture: Fixture;
  competition: Competition;
  model: LeagueModel;
  history: HistoricalMatch[];
  odds: OddsSnapshot[];
  now: Date;
  config: EngineConfig;
  homeTeamName: string;
  awayTeamName: string;
}

interface Quote {
  market: MarketKey;
  marketName: string;
  category: MarketDefinition["category"];
  selection: string;
  label: string;
  line: number | null;
  probability: number;
  marketFactor: number;
  notes?: string[];
}

const MARKET_FACTOR: Record<MarketKey, number> = {
  "1x2": 1,
  double_chance: 1,
  over_under: 1,
  btts: 0.95,
  team_totals: 0.9,
  correct_score: 0.68,
  asian_handicap: 0.95,
  european_handicap: 0.9,
};

const MARKET_NAMES: Record<MarketKey, string> = {
  "1x2": "Match Result (1X2)",
  double_chance: "Double Chance",
  over_under: "Total Goals",
  btts: "Both Teams To Score",
  team_totals: "Team Total Goals",
  correct_score: "Correct Score",
  asian_handicap: "Asian Handicap",
  european_handicap: "European Handicap",
};

const MARKET_CATEGORY: Record<MarketKey, MarketDefinition["category"]> = {
  "1x2": "result",
  double_chance: "result",
  over_under: "goals",
  btts: "goals",
  team_totals: "goals",
  correct_score: "goals",
  asian_handicap: "handicap",
  european_handicap: "handicap",
};

export function buildQuotes(matrix: ScoreMatrix, homeName: string, awayName: string): Quote[] {
  const quotes: Quote[] = [];
  const push = (quote: Omit<Quote, "marketName" | "category" | "marketFactor">) => {
    quotes.push({
      ...quote,
      marketName: MARKET_NAMES[quote.market],
      category: MARKET_CATEGORY[quote.market],
      marketFactor: MARKET_FACTOR[quote.market],
    });
  };

  const outcomes = oneXTwo(matrix);
  push({ market: "1x2", selection: "home", label: homeName, line: null, probability: outcomes.home });
  push({ market: "1x2", selection: "draw", label: "Draw", line: null, probability: outcomes.draw });
  push({ market: "1x2", selection: "away", label: awayName, line: null, probability: outcomes.away });

  const dc = doubleChance(outcomes);
  push({ market: "double_chance", selection: "home_or_draw", label: `${homeName} or Draw`, line: null, probability: dc.homeOrDraw });
  push({ market: "double_chance", selection: "home_or_away", label: `${homeName} or ${awayName}`, line: null, probability: dc.homeOrAway });
  push({ market: "double_chance", selection: "draw_or_away", label: `Draw or ${awayName}`, line: null, probability: dc.drawOrAway });

  for (const line of [1.5, 2.5, 3.5]) {
    const over = totalOver(matrix, line);
    push({ market: "over_under", selection: "over", label: `Over ${line} goals`, line, probability: over });
    push({ market: "over_under", selection: "under", label: `Under ${line} goals`, line, probability: 1 - over });
  }

  const btts = bttsYes(matrix);
  push({ market: "btts", selection: "yes", label: "Both teams to score — Yes", line: null, probability: btts });
  push({ market: "btts", selection: "no", label: "Both teams to score — No", line: null, probability: 1 - btts });

  for (const side of ["home", "away"] as const) {
    const teamName = side === "home" ? homeName : awayName;
    for (const line of [0.5, 1.5, 2.5]) {
      const over = teamTotalOver(matrix, side, line);
      push({
        market: "team_totals",
        selection: `${side}_over`,
        label: `${teamName} over ${line} goals`,
        line,
        probability: over,
      });
      push({
        market: "team_totals",
        selection: `${side}_under`,
        label: `${teamName} under ${line} goals`,
        line,
        probability: 1 - over,
      });
    }
  }

  for (const score of correctScores(matrix, 6)) {
    push({
      market: "correct_score",
      selection: score.score,
      label: `Correct score ${score.score}`,
      line: null,
      probability: score.probability,
      notes: ["Correct score is a high-variance market; calibration is weaker than 1X2."],
    });
  }

  for (const line of [-1.5, -1, -0.5, 0, 0.5, 1, 1.5]) {
    for (const side of ["home", "away"] as const) {
      const outcome = asianHandicap(matrix, side, line);
      const teamName = side === "home" ? homeName : awayName;
      const conditional = handicapConditionalProbability(outcome);
      if (!(conditional > 0)) continue;
      push({
        market: "asian_handicap",
        selection: side,
        label: `${teamName} ${line > 0 ? "+" : ""}${line} (AH)`,
        line,
        probability: conditional,
        notes: [
          outcome.push > 0.0005
            ? `Push probability ${(outcome.push * 100).toFixed(1)}% — stake returned on the exact handicap.`
            : "",
        ].filter(Boolean) as string[],
      });
    }
  }

  for (const line of [-1, 0, 1]) {
    for (const side of ["home", "away"] as const) {
      const outcome = europeanHandicap(matrix, side, line);
      const teamName = side === "home" ? homeName : awayName;
      push({
        market: "european_handicap",
        selection: side,
        label: `${teamName} ${line > 0 ? "+" : ""}${line} (EH)`,
        line,
        probability: outcome.win,
        notes: [`Adjusted draw probability ${(outcome.push * 100).toFixed(1)}%.`],
      });
    }
  }

  return quotes;
}

interface PriceLookup {
  best: { snapshot: OddsSnapshot; devig: number | null; devigApplied: boolean } | null;
  available: boolean;
}

function buildPriceLookup(odds: OddsSnapshot[]): (market: MarketKey, line: number | null, selection: string) => PriceLookup {
  // bookmaker -> market|line -> selection -> snapshot
  const byBook = new Map<string, Map<string, Map<string, OddsSnapshot>>>();

  for (const snapshot of odds) {
    const lineKey = `${snapshot.market}|${snapshot.line ?? "na"}`;
    let book = byBook.get(snapshot.bookmaker);
    if (!book) {
      book = new Map();
      byBook.set(snapshot.bookmaker, book);
    }
    let group = book.get(lineKey);
    if (!group) {
      group = new Map();
      book.set(lineKey, group);
    }
    // Keep the freshest quote per book/market/line/selection.
    const existing = group.get(snapshot.selection);
    if (!existing || new Date(snapshot.capturedAt) >= new Date(existing.capturedAt)) {
      group.set(snapshot.selection, snapshot);
    }
  }

  // Pre-compute de-vigged probabilities per book/market/line.
  const devig = new Map<string, Map<string, number>>();
  for (const [bookmaker, book] of byBook) {
    for (const [lineKey, group] of book) {
      const entries = [...group.values()];
      if (entries.length < 2) continue;
      const probabilities = noVigProbabilities(entries.map((entry) => entry.oddsDecimal));
      const map = new Map<string, number>();
      entries.forEach((entry, index) => map.set(entry.selection, probabilities[index]));
      devig.set(`${bookmaker}|${lineKey}`, map);
    }
  }

  return (market, line, selection) => {
    const lineKey = `${market}|${line ?? "na"}`;
    let best: { snapshot: OddsSnapshot; devig: number | null; devigApplied: boolean } | null = null;

    for (const [bookmaker, book] of byBook) {
      const group = book.get(lineKey);
      const snapshot = group?.get(selection);
      if (!snapshot) continue;
      if (!best || snapshot.oddsDecimal > best.snapshot.oddsDecimal) {
        const devigMap = devig.get(`${bookmaker}|${lineKey}`);
        const devigValue = devigMap?.get(selection) ?? null;
        best = {
          snapshot,
          devig: devigValue,
          devigApplied: devigValue !== null,
        };
      }
    }

    return { best, available: odds.length > 0 };
  };
}

export function predictFixture(input: PredictFixtureInput): MatchPrediction {
  const { fixture, competition, model, history, odds, now, config } = input;

  const goals = expectedGoals(model.strength, fixture.homeTeamId, fixture.awayTeamId);
  const matrix = buildScoreMatrix(goals.home, goals.away, model.rho, config.maxGoals);
  const outcomes = oneXTwo(matrix);
  const homeForm = buildForm(history, fixture.homeTeamId, now);
  const awayForm = buildForm(history, fixture.awayTeamId, now);
  const homeRating = model.elo.ratings[fixture.homeTeamId] ?? 1500;
  const awayRating = model.elo.ratings[fixture.awayTeamId] ?? 1500;

  const homeSample = model.strength.effectiveSample[fixture.homeTeamId] ?? 0;
  const awaySample = model.strength.effectiveSample[fixture.awayTeamId] ?? 0;
  const sampleScore = Math.min(1, Math.min(homeSample, awaySample) / 15);

  const quality = dataQualityScore({
    coverageLevel: competition.coverage.level,
    homeSampleSize: homeSample,
    awaySampleSize: awaySample,
    hasHistoricalResults: competition.coverage.historicalResults,
    hasOdds: odds.length > 0,
    hasLineupsOrNews: competition.coverage.lineups || competition.coverage.injuries,
  });

  const quotes = buildQuotes(matrix, input.homeTeamName, input.awayTeamName);
  const lookup = buildPriceLookup(odds);

  const markets: MarketPrediction[] = quotes.map((quote) => {
    const { best } = lookup(quote.market, quote.line, quote.selection);
    const notes = [...(quote.notes ?? [])];

    let probability = quote.probability;
    let implied: number | null = null;
    let devigApplied = false;

    if (best?.devig != null) {
      implied = best.devig;
      devigApplied = true;
      probability = blendWithMarket(quote.probability, best.devig, config.marketBlend);
    } else if (best) {
      implied = impliedProbability(best.snapshot.oddsDecimal);
      notes.push("Single-sided quote: the bookmaker margin cannot be removed, so the edge uses the raw implied price.");
    }

    const agreement =
      implied === null ? 0.5 : 1 - Math.min(Math.abs(quote.probability - implied) / 0.3, 1) * 0.6;

    const confidence = confidenceScore({
      sampleScore,
      coverageLevel: competition.coverage.level,
      agreement,
      marketFactor: quote.marketFactor,
    });

    let ev: number | null = null;
    if (best) {
      ev =
        quote.market === "asian_handicap"
          ? asianHandicapExpectedValue(asianHandicap(matrix, quote.selection === "home" ? "home" : "away", quote.line ?? 0), best.snapshot.oddsDecimal)
          : computeExpectedValue(probability, best.snapshot.oddsDecimal);
    }

    const age = best ? oddsAgeMinutes(best.snapshot.capturedAt, now) : null;

    const edge = implied === null ? null : probability - implied;
    const edgeFloor = requiredEdge(quote.probability, Math.min(homeSample, awaySample), config);

    const classification = classifySelection({
      hasPrice: Boolean(best),
      expectedValue: ev,
      edge,
      edgeFloor,
      confidence,
      dataQuality: quality.score,
      oddsAgeMinutes: age,
      isSuspended: best?.snapshot.isSuspended ?? false,
      config,
    });

    if (best && !best.snapshot.isVerified) {
      notes.push(`Price source "${best.snapshot.source}" is unverified.`);
    }

    return {
      market: quote.market,
      marketName: quote.marketName,
      category: quote.category,
      selection: quote.selection,
      selectionLabel: quote.label,
      line: quote.line,
      probability,
      modelProbability: quote.probability,
      fairOdds: fairOdds(probability),
      requiredEdge: edgeFloor,
      observedOdds: best?.snapshot.oddsDecimal ?? null,
      bookmaker: best?.snapshot.bookmaker ?? null,
      impliedProbability: implied,
      devigApplied,
      edge: implied === null ? null : probability - implied,
      expectedValue: ev,
      oddsCapturedAt: best?.snapshot.capturedAt ?? null,
      oddsAgeMinutes: age,
      oddsSource: best?.snapshot.source ?? null,
      oddsVerified: best?.snapshot.isVerified ?? false,
      status: classification.status,
      confidence,
      notes,
    };
  });

  const warnings: string[] = [];
  if (competition.coverage.level === "C") {
    warnings.push("Coverage level C: fixtures and basic results only, so recommendations are withheld.");
  }
  if (model.matchesUsed < 60) {
    warnings.push(`Only ${model.matchesUsed} historical matches back this competition model.`);
  }
  if (!competition.coverage.lineups) {
    warnings.push("Lineup data is unavailable; team news is not part of the model.");
  }
  if (odds.length === 0) {
    warnings.push("No bookmaker prices captured for this fixture.");
  }
  if (Math.abs(model.rho) < 0.001 && model.rhoFitted) {
    warnings.push("Fitted Dixon-Coles rho is near zero; the low-score correction is effectively inactive.");
  }

  const sanity = Math.abs(outcomes.home + outcomes.draw + outcomes.away - 1);
  if (sanity > 1e-6) {
    warnings.push(`Outcome probabilities sum to ${(outcomes.home + outcomes.draw + outcomes.away).toFixed(6)}.`);
  }

  return {
    fixtureId: fixture.id,
    competitionId: fixture.competitionId,
    generatedAt: now.toISOString(),
    dataCutoffAt: model.asOf,
    modelVersion: config.modelVersion,
    matrix,
    expectedGoals: { home: goals.home, away: goals.away },
    outcomes,
    elo: {
      home: homeRating,
      away: awayRating,
      expectedHomeScore: eloExpectedHomeScore(homeRating, awayRating),
    },
    form: { home: homeForm, away: awayForm },
    topScores: correctScores(matrix, 8),
    confidence: confidenceScore({
      sampleScore,
      coverageLevel: competition.coverage.level,
      agreement: 0.6,
      marketFactor: 1,
    }),
    dataQuality: quality.score,
    markets,
    unsupported: UNMODELLED_MARKETS.map((market) => ({
      key: market.key,
      name: market.name,
      reason: market.reason,
    })),
    warnings: [...warnings, ...quality.notes],
    featureSnapshot: {
      modelVersion: config.modelVersion,
      mu: model.strength.mu,
      homeAdvantage: model.strength.homeAdvantage,
      rho: model.rho,
      rhoFitted: model.rhoFitted,
      rhoLogLikelihood: Number.isFinite(model.rhoLogLikelihood) ? model.rhoLogLikelihood : null,
      halfLifeDays: model.halfLifeDays,
      marketBlend: config.marketBlend,
      expectedGoals: { home: goals.home, away: goals.away },
      elo: { home: homeRating, away: awayRating },
      form: {
        home: {
          matches: homeForm.matches,
          pointsPerGame: homeForm.weightedPointsPerGame,
          goalsFor: homeForm.weightedGoalsFor,
          goalsAgainst: homeForm.weightedGoalsAgainst,
        },
        away: {
          matches: awayForm.matches,
          pointsPerGame: awayForm.weightedPointsPerGame,
          goalsFor: awayForm.weightedGoalsFor,
          goalsAgainst: awayForm.weightedGoalsAgainst,
        },
      },
      sample: { home: homeSample, away: awaySample, matchesUsed: model.matchesUsed },
      coverageLevel: competition.coverage.level,
      dataQuality: quality.score,
      oddsSnapshots: odds.length,
      supportedMarkets: SUPPORTED_MARKETS.map((market) => market.key),
    },
  };
}

export function predictionsByMarket(prediction: MatchPrediction): { market: string; rows: MarketPrediction[] }[] {
  const groups = new Map<string, MarketPrediction[]>();
  for (const market of prediction.markets) {
    const rows = groups.get(market.market) ?? [];
    rows.push(market);
    groups.set(market.market, rows);
  }
  return [...groups.entries()].map(([market, rows]) => ({ market, rows }));
}
