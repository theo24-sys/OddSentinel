/**
 * Repository layer.
 *
 * Pages and API routes read from here rather than calling the engine directly, so swapping
 * the demo dataset for Supabase queries happens in one place. Everything is memoised per
 * process: fitting a league model and running a walk-forward backtest is not cheap.
 */

import type {
  Competition,
  Fixture,
  HistoricalMatch,
  MarketKey,
  OddsSnapshot,
  RecommendationStatus,
  Team,
} from "@/lib/domain/types";
import type { BacktestReport, BacktestMetrics, ModelMetrics } from "@/lib/engine/backtest";
import { runBacktest } from "@/lib/engine/backtest";
import type { CalibrationBin } from "@/lib/engine/calibration";
import { engineConfig, type EngineConfig } from "@/lib/engine/config";
import type { LeagueModel } from "@/lib/engine/model";
import { fitLeagueModel } from "@/lib/engine/model";
import type { MarketPrediction, MatchPrediction } from "@/lib/engine/predict";
import { predictFixture } from "@/lib/engine/predict";
import { isActionable } from "@/lib/engine/value";
import { getProviders } from "@/lib/providers";
import { getDemoDataset, type DemoDataset } from "./dataset";

export interface FixtureView {
  fixture: Fixture;
  competition: Competition;
  homeTeam: Team;
  awayTeam: Team;
  prediction: MatchPrediction;
}

export interface RecommendationView {
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  competitionId: string;
  competitionName: string;
  kickoffAt: string;
  market: MarketKey;
  marketName: string;
  selection: string;
  selectionLabel: string;
  line: number | null;
  probability: number;
  fairOdds: number;
  observedOdds: number | null;
  bookmaker: string | null;
  edge: number | null;
  expectedValue: number | null;
  status: RecommendationStatus;
  confidence: number;
  dataQuality: number;
  oddsCapturedAt: string | null;
  notes: string[];
}

export interface CompetitionView {
  competition: Competition;
  teamCount: number;
  scheduledFixtures: number;
  historicalMatches: number;
  model: LeagueModel;
}

export interface AggregatePerformance {
  evaluated: number;
  accuracy: number;
  brier: number;
  logLoss: number;
  roi: number;
  bets: number;
  wins: number;
}

interface StoreCache {
  dataset: DemoDataset;
  config: EngineConfig;
  models: Map<string, LeagueModel>;
  views: FixtureView[] | null;
  backtests: Map<string, BacktestReport>;
}

const globalForStore = globalThis as unknown as { __oddsintelStore?: StoreCache };

function cache(): StoreCache {
  if (!globalForStore.__oddsintelStore) {
    globalForStore.__oddsintelStore = {
      dataset: getDemoDataset(),
      config: engineConfig(),
      models: new Map(),
      views: null,
      backtests: new Map(),
    };
  }
  return globalForStore.__oddsintelStore;
}

export function getConfig(): EngineConfig {
  return cache().config;
}

export function getDatasetMeta() {
  const dataset = cache().dataset;
  const providers = getProviders();
  return {
    generatedAt: dataset.generatedAt,
    competitions: dataset.competitions.length,
    teams: dataset.teams.length,
    fixtures: dataset.fixtures.length,
    historicalMatches: dataset.history.length,
    oddsSnapshots: dataset.odds.length,
    bookmakers: dataset.bookmakers,
    providerNotice: providers.notice,
    isLive: providers.isLive,
  };
}

export function getCompetitionModel(competitionId: string): LeagueModel {
  const store = cache();
  const existing = store.models.get(competitionId);
  if (existing) return existing;

  const model = fitLeagueModel(
    store.dataset.history,
    competitionId,
    new Date(store.dataset.generatedAt),
    store.config,
  );
  store.models.set(competitionId, model);
  return model;
}

function buildViews(): FixtureView[] {
  const store = cache();
  const dataset = store.dataset;
  const now = new Date(dataset.generatedAt);
  const competitionById = new Map(dataset.competitions.map((competition) => [competition.id, competition]));
  const teamById = new Map(dataset.teams.map((team) => [team.id, team]));

  const views: FixtureView[] = [];
  for (const fixture of dataset.fixtures) {
    const competition = competitionById.get(fixture.competitionId);
    const homeTeam = teamById.get(fixture.homeTeamId);
    const awayTeam = teamById.get(fixture.awayTeamId);
    if (!competition || !homeTeam || !awayTeam) continue;

    const prediction = predictFixture({
      fixture,
      competition,
      model: getCompetitionModel(fixture.competitionId),
      history: dataset.history,
      odds: dataset.oddsByFixture.get(fixture.id) ?? [],
      now,
      config: store.config,
      homeTeamName: homeTeam.name,
      awayTeamName: awayTeam.name,
    });

    views.push({ fixture, competition, homeTeam, awayTeam, prediction });
  }

  views.sort((left, right) => new Date(left.fixture.kickoffAt).getTime() - new Date(right.fixture.kickoffAt).getTime());
  return views;
}

export function getFixtureViews(): FixtureView[] {
  const store = cache();
  if (!store.views) store.views = buildViews();
  return store.views;
}

export function getFixtureView(fixtureId: string): FixtureView | undefined {
  return getFixtureViews().find((view) => view.fixture.id === fixtureId);
}

export function getCompetitionViews(): CompetitionView[] {
  const dataset = cache().dataset;
  return dataset.competitions.map((competition) => {
    const teams = new Set<string>();
    for (const match of dataset.history) {
      if (match.competitionId !== competition.id) continue;
      teams.add(match.homeTeamId);
      teams.add(match.awayTeamId);
    }
    return {
      competition,
      teamCount: teams.size,
      scheduledFixtures: dataset.fixtures.filter((fixture) => fixture.competitionId === competition.id).length,
      historicalMatches: dataset.history.filter((match) => match.competitionId === competition.id).length,
      model: getCompetitionModel(competition.id),
    };
  });
}

export function getRecommendations(): RecommendationView[] {
  const views = getFixtureViews();
  const rows: RecommendationView[] = [];

  for (const view of views) {
    for (const market of view.prediction.markets) {
      if (market.status === "NEUTRAL" || market.status === "EXPIRED" || market.status === "SUSPENDED") continue;
      rows.push(toRecommendation(view, market));
    }
  }

  return rows.sort((left, right) => (right.expectedValue ?? -1) - (left.expectedValue ?? -1));
}

export function getActionableRecommendations(): RecommendationView[] {
  return getRecommendations().filter((row) => isActionable(row.status));
}

function toRecommendation(view: FixtureView, market: MarketPrediction): RecommendationView {
  return {
    fixtureId: view.fixture.id,
    homeTeam: view.homeTeam.name,
    awayTeam: view.awayTeam.name,
    competitionId: view.competition.id,
    competitionName: view.competition.name,
    kickoffAt: view.fixture.kickoffAt,
    market: market.market,
    marketName: market.marketName,
    selection: market.selection,
    selectionLabel: market.selectionLabel,
    line: market.line,
    probability: market.probability,
    fairOdds: market.fairOdds,
    observedOdds: market.observedOdds,
    bookmaker: market.bookmaker,
    edge: market.edge,
    expectedValue: market.expectedValue,
    status: market.status,
    confidence: market.confidence,
    dataQuality: view.prediction.dataQuality,
    oddsCapturedAt: market.oddsCapturedAt,
    notes: market.notes,
  };
}

export function getOddsForFixture(fixtureId: string): OddsSnapshot[] {
  return cache().dataset.oddsByFixture.get(fixtureId) ?? [];
}

export function getHistoryForCompetition(competitionId: string): HistoricalMatch[] {
  return cache().dataset.history.filter((match) => match.competitionId === competitionId);
}

export function getBacktestReport(competitionId: string): BacktestReport {
  const store = cache();
  const existing = store.backtests.get(competitionId);
  if (existing) return existing;

  const report = runBacktest(
    competitionId,
    store.dataset.history,
    store.dataset.oddsByFixture,
    store.config,
    new Date(store.dataset.generatedAt),
  );
  store.backtests.set(competitionId, report);
  return report;
}

export function getBacktestReports(): BacktestReport[] {
  return cache().dataset.competitions.map((competition) => getBacktestReport(competition.id));
}

function combineMetrics(rows: BacktestMetrics[]): AggregatePerformance {
  const evaluated = rows.reduce((sum, row) => sum + row.evaluated, 0);
  const bets = rows.reduce((sum, row) => sum + row.bets, 0);
  const wins = rows.reduce((sum, row) => sum + row.wins, 0);
  const weighted = (pick: (row: BacktestMetrics) => number) =>
    evaluated === 0 ? 0 : rows.reduce((sum, row) => sum + pick(row) * row.evaluated, 0) / evaluated;
  const roi = bets === 0 ? 0 : rows.reduce((sum, row) => sum + row.roi * row.bets, 0) / bets;

  return {
    evaluated,
    accuracy: weighted((row) => row.accuracy),
    brier: weighted((row) => row.brier),
    logLoss: weighted((row) => row.logLoss),
    roi,
    bets,
    wins,
  };
}

function combineModelMetrics(rows: ModelMetrics[]): ModelMetrics {
  const evaluated = rows.reduce((sum, row) => sum + row.evaluated, 0);
  const weighted = (pick: (row: ModelMetrics) => number) =>
    evaluated === 0 ? 0 : rows.reduce((sum, row) => sum + pick(row) * row.evaluated, 0) / evaluated;

  return {
    evaluated,
    accuracy: weighted((row) => row.accuracy),
    brier: weighted((row) => row.brier),
    logLoss: weighted((row) => row.logLoss),
  };
}

function combineCalibration(reports: BacktestReport[]): CalibrationBin[] {
  const bins: CalibrationBin[] = [];
  const first = reports[0]?.calibration ?? [];
  for (let index = 0; index < first.length; index += 1) {
    const rows = reports.map((report) => report.calibration[index]).filter(Boolean);
    const count = rows.reduce((sum, row) => sum + row.count, 0);
    bins.push({
      lower: rows[0]?.lower ?? 0,
      upper: rows[0]?.upper ?? 0,
      count,
      meanPredicted:
        count === 0 ? 0 : rows.reduce((sum, row) => sum + row.meanPredicted * row.count, 0) / count,
      observedRate: count === 0 ? 0 : rows.reduce((sum, row) => sum + row.observedRate * row.count, 0) / count,
    });
  }
  return bins;
}

export function getAggregatePerformance(): {
  result: AggregatePerformance;
  overUnder25: AggregatePerformance;
  btts: AggregatePerformance;
  modelComparison: {
    independentPoisson: ModelMetrics;
    dixonColes: ModelMetrics;
  };
  calibration: CalibrationBin[];
  reports: BacktestReport[];
} {
  const reports = getBacktestReports();
  return {
    result: combineMetrics(reports.map((report) => report.result)),
    overUnder25: combineMetrics(reports.map((report) => report.overUnder25)),
    btts: combineMetrics(reports.map((report) => report.btts)),
    modelComparison: {
      independentPoisson: combineModelMetrics(reports.map((report) => report.modelComparison.independentPoisson)),
      dixonColes: combineModelMetrics(reports.map((report) => report.modelComparison.dixonColes)),
    },
    calibration: combineCalibration(reports),
    reports,
  };
}
