import type { FixtureView, RecommendationView } from "@/lib/data/store";
import type { MarketPrediction, MatchPrediction } from "@/lib/engine/predict";
import { isActionable } from "@/lib/engine/value";

export function marketPayload(market: MarketPrediction) {
  return {
    market: market.market,
    market_name: market.marketName,
    selection: market.selection,
    label: market.selectionLabel,
    line: market.line,
    probability: market.probability,
    model_probability: market.modelProbability,
    fair_odds: market.fairOdds,
    observed_odds: market.observedOdds,
    bookmaker: market.bookmaker,
    implied_probability: market.impliedProbability,
    devig_applied: market.devigApplied,
    edge: market.edge,
    required_edge: market.requiredEdge,
    expected_value: market.expectedValue,
    odds_captured_at: market.oddsCapturedAt,
    odds_age_minutes: market.oddsAgeMinutes,
    odds_source: market.oddsSource,
    price_verified: market.oddsVerified,
    status: market.status,
    confidence: market.confidence,
    notes: market.notes,
  };
}

export function predictionPayload(prediction: MatchPrediction) {
  return {
    fixture_id: prediction.fixtureId,
    competition_id: prediction.competitionId,
    model_version: prediction.modelVersion,
    generated_at: prediction.generatedAt,
    data_cutoff_at: prediction.dataCutoffAt,
    expected_goals: prediction.expectedGoals,
    probability_1x2: prediction.outcomes,
    dixon_coles_rho: prediction.matrix.rho,
    elo: prediction.elo,
    confidence: prediction.confidence,
    data_quality: prediction.dataQuality,
    scoreline_matrix: prediction.matrix.probabilities,
    markets: prediction.markets.map(marketPayload),
    unsupported_markets: prediction.unsupported,
    warnings: prediction.warnings,
    feature_snapshot: prediction.featureSnapshot,
  };
}

export function fixtureSummary(view: FixtureView) {
  const prediction = view.prediction;
  return {
    fixture_id: view.fixture.id,
    kickoff_at: view.fixture.kickoffAt,
    status: view.fixture.status,
    competition: {
      id: view.competition.id,
      name: view.competition.name,
      country: view.competition.country,
      coverage_level: view.competition.coverage.level,
    },
    home_team: { id: view.homeTeam.id, name: view.homeTeam.name },
    away_team: { id: view.awayTeam.id, name: view.awayTeam.name },
    model: prediction
      ? {
          version: prediction.modelVersion,
          data_cutoff_at: prediction.dataCutoffAt,
          expected_goals: prediction.expectedGoals,
          probability_1x2: prediction.outcomes,
          confidence: prediction.confidence,
          data_quality: prediction.dataQuality,
        }
      : null,
    prediction_available: prediction !== null,
    markets_analysed: prediction?.markets.length ?? 0,
    actionable: prediction?.markets
      .filter((market) => isActionable(market.status))
      .map((market) => ({
        market: market.market,
        selection: market.selection,
        line: market.line,
        probability: market.probability,
        observed_odds: market.observedOdds,
        expected_value: market.expectedValue,
        status: market.status,
      })) ?? [],
    warnings: prediction?.warnings ?? ["Prediction unavailable: at least 60 real historical matches are required."],
  };
}

export function recommendationPayload(row: RecommendationView) {
  return {
    fixture_id: row.fixtureId,
    fixture: `${row.homeTeam} vs ${row.awayTeam}`,
    competition: row.competitionName,
    kickoff_at: row.kickoffAt,
    market: row.market,
    market_name: row.marketName,
    selection: row.selection,
    label: row.selectionLabel,
    line: row.line,
    probability: row.probability,
    fair_odds: row.fairOdds,
    observed_odds: row.observedOdds,
    bookmaker: row.bookmaker,
    edge: row.edge,
    expected_value: row.expectedValue,
    status: row.status,
    confidence: row.confidence,
    data_quality: row.dataQuality,
    odds_captured_at: row.oddsCapturedAt,
    notes: row.notes,
  };
}
