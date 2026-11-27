/**
 * AI interpretation layer.
 *
 * Groq receives verified numbers and returns prose and rationale. Every selection it
 * returns is re-checked against the stored model prediction before it reaches the user:
 * an AI recommendation that the engine did not support is dropped, not published.
 */

import type { FixtureView, RecommendationView } from "@/lib/data/store";
import { getActionableRecommendations, getRecommendations, getFixtureView } from "@/lib/data/store";
import type { CouponResult } from "@/lib/engine/coupon";
import { isActionable } from "@/lib/engine/value";
import type { MarketPrediction, MatchPrediction } from "@/lib/engine/predict";
import type { RecommendationStatus } from "@/lib/domain/types";
import { GROQ_MODEL, groqStructured, isGroqConfigured } from "./client";
import { BETTING_INSTRUCTIONS_PROMPT, DAILY_OPPORTUNITY_PROMPT, MATCH_ANALYSIS_PROMPT } from "./prompts";
import {
  BETTING_INSTRUCTIONS_JSON_SCHEMA,
  DAILY_BRIEF_JSON_SCHEMA,
  MATCH_REPORT_JSON_SCHEMA,
  bettingInstructionsSchema,
  dailyBriefSchema,
  matchReportSchema,
  type GroqMatchReport,
} from "./schemas";

export interface VerifiedMarket {
  market: string;
  marketName: string;
  selection: string;
  label: string;
  line: number | null;
  probability: number;
  fairOdds: number;
  observedOdds: number | null;
  bookmaker: string | null;
  status: RecommendationStatus;
  reasoning: string;
  riskFactors: string[];
}

export interface MatchAnalysis {
  fixtureId: string;
  source: "groq" | "template";
  model: string | null;
  latencyMs: number | null;
  attempts: number;
  note: string;
  summary: string;
  recommendedMarkets: VerifiedMarket[];
  rejectedRecommendations: { market: string; selection: string; line: number | null; reason: string }[];
  avoidMarkets: string[];
  warnings: string[];
  finalAssessment: string;
  generatedAt: string;
}

const round = (value: number, digits = 4) => Math.round(value * 10 ** digits) / 10 ** digits;
const fmtPct = (value: number) => `${(value * 100).toFixed(1)}%`;
type ModelledFixtureView = FixtureView & { prediction: MatchPrediction };

function lineMatches(left: number | null, right: number | null): boolean {
  if (left === null && right === null) return true;
  if (left === null || right === null) return false;
  return Math.abs(left - right) < 1e-6;
}

function riskFactorsFor(view: ModelledFixtureView, market: MarketPrediction): string[] {
  const risks: string[] = [];
  if (!market.oddsVerified) risks.push("The price is from an unverified feed.");
  if (market.oddsAgeMinutes !== null && market.oddsAgeMinutes >= 0) {
    risks.push(`Price captured ${Math.round(market.oddsAgeMinutes)} minutes before analysis.`);
  }
  if (!view.competition.coverage.lineups) risks.push("No lineup data is modelled, so late team news is not reflected.");
  if (view.prediction.dataQuality < 0.75) risks.push("Data quality for this competition is below the comfortable range.");
  if (market.market === "correct_score") risks.push("Correct score is a high-variance market.");
  if (market.market === "asian_handicap" || market.market === "european_handicap") {
    risks.push("Handicap markets settle on the adjusted score; pushes return the stake.");
  }
  if (view.prediction.warnings.length > 0) risks.push(...view.prediction.warnings.slice(0, 2));
  return [...new Set(risks)].slice(0, 6);
}

export function buildMatchEvidence(view: ModelledFixtureView) {
  const prediction = view.prediction;
  const core = prediction.markets.filter(
    (market) =>
      ["1x2", "double_chance", "btts"].includes(market.market) ||
      (market.market === "over_under" && market.line === 2.5),
  );
  const notable = prediction.markets
    .filter((market) => market.status !== "NEUTRAL" && !core.includes(market))
    .slice(0, 12);
  const evidenceMarkets = [...core, ...notable];

  return {
    fixture: {
      id: view.fixture.id,
      competition: view.competition.name,
      country: view.competition.country,
      kickoff_utc: view.fixture.kickoffAt,
      home_team: view.homeTeam.name,
      away_team: view.awayTeam.name,
      coverage_level: view.competition.coverage.level,
      data_cutoff: prediction.dataCutoffAt,
      generated_at: prediction.generatedAt,
    },
    model: {
      version: prediction.modelVersion,
      expected_goals: {
        home: round(prediction.expectedGoals.home, 2),
        away: round(prediction.expectedGoals.away, 2),
      },
      dixon_coles_rho: round(prediction.matrix.rho, 3),
      outcome_probabilities: {
        home: round(prediction.outcomes.home),
        draw: round(prediction.outcomes.draw),
        away: round(prediction.outcomes.away),
      },
      most_likely_scores: prediction.topScores.slice(0, 5).map((score) => ({
        score: score.score,
        probability: round(score.probability),
      })),
      confidence: round(prediction.confidence, 3),
      data_quality: round(prediction.dataQuality, 3),
      elo: {
        home: Math.round(prediction.elo.home),
        away: Math.round(prediction.elo.away),
        expected_home_score: round(prediction.elo.expectedHomeScore, 3),
      },
      form: {
        home: {
          matches: prediction.form.home.matches,
          weighted_points_per_game: round(prediction.form.home.weightedPointsPerGame, 2),
          weighted_goals_for: round(prediction.form.home.weightedGoalsFor, 2),
          weighted_goals_against: round(prediction.form.home.weightedGoalsAgainst, 2),
          recent: prediction.form.home.results.slice(0, 5).map((entry) => entry.result).join(""),
        },
        away: {
          matches: prediction.form.away.matches,
          weighted_points_per_game: round(prediction.form.away.weightedPointsPerGame, 2),
          weighted_goals_for: round(prediction.form.away.weightedGoalsFor, 2),
          weighted_goals_against: round(prediction.form.away.weightedGoalsAgainst, 2),
          recent: prediction.form.away.results.slice(0, 5).map((entry) => entry.result).join(""),
        },
      },
    },
    markets: evidenceMarkets.map((market) => ({
      market: market.market,
      selection: market.selection,
      line: market.line,
      probability: round(market.probability),
      fair_odds: round(market.fairOdds, 2),
      observed_odds: market.observedOdds,
      bookmaker: market.bookmaker,
      implied_probability: market.impliedProbability === null ? null : round(market.impliedProbability),
      edge: market.edge === null ? null : round(market.edge),
      expected_value: market.expectedValue === null ? null : round(market.expectedValue),
      status: market.status,
      confidence: round(market.confidence, 3),
      odds_age_minutes: market.oddsAgeMinutes === null ? null : Math.round(market.oddsAgeMinutes),
      price_verified: market.oddsVerified,
    })),
    unsupported_markets: prediction.unsupported.map((market) => market.name),
    warnings: prediction.warnings,
  };
}

export function verifyReport(report: GroqMatchReport, view: ModelledFixtureView): {
  accepted: VerifiedMarket[];
  rejected: { market: string; selection: string; line: number | null; reason: string }[];
} {
  const accepted: VerifiedMarket[] = [];
  const rejected: { market: string; selection: string; line: number | null; reason: string }[] = [];

  for (const recommendation of report.recommended_markets) {
    const market = view.prediction.markets.find(
      (candidate) =>
        candidate.market === recommendation.market &&
        candidate.selection === recommendation.selection &&
        lineMatches(candidate.line, recommendation.line),
    );

    if (!market) {
      rejected.push({
        market: recommendation.market,
        selection: recommendation.selection,
        line: recommendation.line,
        reason: "Not present in the stored model prediction.",
      });
      continue;
    }
    if (!isActionable(market.status)) {
      rejected.push({
        market: recommendation.market,
        selection: recommendation.selection,
        line: recommendation.line,
        reason: `Engine classified this selection as ${market.status}.`,
      });
      continue;
    }
    if (market.observedOdds === null) {
      rejected.push({
        market: recommendation.market,
        selection: recommendation.selection,
        line: recommendation.line,
        reason: "No valid price is stored for this selection.",
      });
      continue;
    }
    if (Math.abs(market.probability - recommendation.probability) > 0.03) {
      rejected.push({
        market: recommendation.market,
        selection: recommendation.selection,
        line: recommendation.line,
        reason: `Stated probability ${fmtPct(recommendation.probability)} differs from the model ${fmtPct(market.probability)}.`,
      });
      continue;
    }

    accepted.push({
      market: market.market,
      marketName: market.marketName,
      selection: market.selection,
      label: market.selectionLabel,
      line: market.line,
      probability: market.probability,
      fairOdds: market.fairOdds,
      observedOdds: market.observedOdds,
      bookmaker: market.bookmaker,
      status: market.status,
      reasoning: recommendation.reasoning,
      riskFactors: [...recommendation.risk_factors, ...riskFactorsFor(view, market)].slice(0, 6),
    });
  }

  return { accepted, rejected };
}

export function templateAnalysis(view: ModelledFixtureView, note: string, source: "template"): MatchAnalysis {
  const prediction = view.prediction;
  const actionable = prediction.markets
    .filter((market) => isActionable(market.status))
    .sort((left, right) => (right.expectedValue ?? 0) - (left.expectedValue ?? 0));
  const avoid = prediction.markets.filter((market) => market.status === "AVOID");

  const summary =
    `${view.homeTeam.name} vs ${view.awayTeam.name}: the model expects ${prediction.expectedGoals.home.toFixed(2)} ` +
    `against ${prediction.expectedGoals.away.toFixed(2)} goals, giving a 1X2 split of ` +
    `${fmtPct(prediction.outcomes.home)} / ${fmtPct(prediction.outcomes.draw)} / ${fmtPct(prediction.outcomes.away)}. ` +
    `Dixon-Coles rho is ${prediction.matrix.rho.toFixed(3)}, data quality is ${fmtPct(prediction.dataQuality)} ` +
    `and model confidence is ${fmtPct(prediction.confidence)}.`;

  const recommendedMarkets: VerifiedMarket[] = actionable.slice(0, 4).map((market) => ({
    market: market.market,
    marketName: market.marketName,
    selection: market.selection,
    label: market.selectionLabel,
    line: market.line,
    probability: market.probability,
    fairOdds: market.fairOdds,
    observedOdds: market.observedOdds,
    bookmaker: market.bookmaker,
    status: market.status,
    reasoning:
      `Model probability ${fmtPct(market.probability)} against a de-vigged implied ${fmtPct(market.impliedProbability ?? 0)}, ` +
      `expected value ${((market.expectedValue ?? 0) * 100).toFixed(1)}% at ${market.observedOdds?.toFixed(2)}.`,
    riskFactors: riskFactorsFor(view, market),
  }));

  return {
    fixtureId: view.fixture.id,
    source,
    model: null,
    latencyMs: null,
    attempts: 0,
    note,
    summary,
    recommendedMarkets,
    rejectedRecommendations: [],
    avoidMarkets: avoid.slice(0, 6).map((market) => `${market.selectionLabel} (${market.marketName})`),
    warnings: prediction.warnings,
    finalAssessment:
      actionable.length === 0
        ? "No selection cleared the value threshold. The model has no actionable edge at the available prices."
        : `${actionable.length} selection(s) cleared the value threshold at publication time.`,
    generatedAt: new Date().toISOString(),
  };
}

export async function generateMatchAnalysis(fixtureId: string): Promise<MatchAnalysis | null> {
  const found = await getFixtureView(fixtureId);
  if (!found?.prediction) return null;
  const view: ModelledFixtureView = { ...found, prediction: found.prediction };

  if (!isGroqConfigured()) {
    return templateAnalysis(
      view,
      "GROQ_API_KEY is not configured, so this report is generated from the verified model output without AI interpretation.",
      "template",
    );
  }

  const evidence = buildMatchEvidence(view);
  const result = await groqStructured(
    {
      system: MATCH_ANALYSIS_PROMPT,
      user: JSON.stringify(evidence, null, 2),
      schemaName: "match_report",
      jsonSchema: MATCH_REPORT_JSON_SCHEMA,
      maxTokens: 1600,
    },
    (value) => matchReportSchema.parse(value),
  );

  if (!result.ok) {
    return templateAnalysis(view, `Groq analysis unavailable: ${result.reason}`, "template");
  }

  const verified = verifyReport(result.data, view);

  return {
    fixtureId: view.fixture.id,
    source: "groq",
    model: result.model,
    latencyMs: result.latencyMs,
    attempts: result.attempts,
    note: "AI interpretation of verified model output. Selections were re-checked against the engine before publication.",
    summary: result.data.summary,
    recommendedMarkets: verified.accepted,
    rejectedRecommendations: verified.rejected,
    avoidMarkets: result.data.avoid_markets,
    warnings: [...result.data.warnings, ...view.prediction.warnings],
    finalAssessment: result.data.final_assessment,
    generatedAt: new Date().toISOString(),
  };
}

export interface DailyBrief {
  source: "groq" | "template";
  model: string | null;
  note: string;
  ranked: {
    fixture: string;
    market: string;
    selection: string;
    odds: number | null;
    expectedValue: number | null;
    confidence: number;
    rationale: string;
    risks: string[];
  }[];
  potential: string[];
  avoid: string[];
  insufficientData: string[];
  overallReport: string;
  generatedAt: string;
}

async function briefFromData(note: string): Promise<DailyBrief> {
  const [actionable, rows] = await Promise.all([getActionableRecommendations(), getRecommendations()]);
  const avoid = rows.filter((row) => row.status === "AVOID").slice(0, 8);
  const insufficient = rows.filter((row) => row.status === "INSUFFICIENT_DATA").slice(0, 8);

  return {
    source: "template",
    model: null,
    note,
    ranked: actionable.slice(0, 8).map((row) => ({
      fixture: `${row.homeTeam} vs ${row.awayTeam}`,
      market: row.marketName,
      selection: row.selectionLabel,
      odds: row.observedOdds,
      expectedValue: row.expectedValue,
      confidence: row.confidence,
      rationale:
        `Expected value ${((row.expectedValue ?? 0) * 100).toFixed(1)}% with ${fmtPct(row.probability)} model probability ` +
        `against a de-vigged implied ${fmtPct(row.edge === null ? 0 : row.probability - row.edge)} at ${row.observedOdds?.toFixed(2)}.`,
      risks: row.notes,
    })),
    potential: actionable
      .filter((row) => row.status === "POTENTIAL_VALUE")
      .slice(0, 8)
      .map((row) => `${row.homeTeam} vs ${row.awayTeam} — ${row.selectionLabel}`),
    avoid: avoid.map((row) => `${row.homeTeam} vs ${row.awayTeam} — ${row.selectionLabel}`),
    insufficientData: insufficient.map(
      (row) => `${row.homeTeam} vs ${row.awayTeam} — ${row.selectionLabel} (${row.status})`,
    ),
    overallReport:
      actionable.length === 0
        ? "No fixture cleared the value thresholds today. An empty card is a valid outcome; forcing selections is not."
        : `${actionable.length} priced selections cleared the value threshold. Rankings are ordered by expected value, not by probability.`,
    generatedAt: new Date().toISOString(),
  };
}

export async function generateDailyBrief(): Promise<DailyBrief> {
  const fallbackNote = "Generated from the verified engine output without AI interpretation.";
  if (!isGroqConfigured()) {
    return briefFromData("GROQ_API_KEY is not configured. " + fallbackNote);
  }

  const [actionableRows, rows] = await Promise.all([getActionableRecommendations(), getRecommendations()]);
  const actionable = actionableRows.slice(0, 16);
  const payload = {
    opportunities: actionable.map((row) => ({
      fixture: `${row.homeTeam} vs ${row.awayTeam}`,
      competition: row.competitionName,
      kickoff_utc: row.kickoffAt,
      market: row.market,
      market_name: row.marketName,
      selection: row.selection,
      selection_label: row.selectionLabel,
      line: row.line,
      probability: round(row.probability),
      odds: row.observedOdds,
      edge: row.edge === null ? null : round(row.edge),
      expected_value: row.expectedValue === null ? null : round(row.expectedValue),
      confidence: round(row.confidence, 3),
      data_quality: round(row.dataQuality, 3),
      status: row.status,
      odds_age_minutes: row.oddsCapturedAt
        ? Math.round((Date.now() - new Date(row.oddsCapturedAt).getTime()) / 60_000)
        : null,
    })),
    avoid: rows
      .filter((row) => row.status === "AVOID")
      .slice(0, 10)
      .map((row) => ({ fixture: `${row.homeTeam} vs ${row.awayTeam}`, selection: row.selectionLabel })),
    insufficient_data: rows
      .filter((row) => row.status === "INSUFFICIENT_DATA")
      .slice(0, 10)
      .map((row) => ({ fixture: `${row.homeTeam} vs ${row.awayTeam}`, selection: row.selectionLabel })),
  };

  const result = await groqStructured(
    {
      system: DAILY_OPPORTUNITY_PROMPT,
      user: JSON.stringify(payload, null, 2),
      schemaName: "daily_brief",
      jsonSchema: DAILY_BRIEF_JSON_SCHEMA,
      maxTokens: 1800,
    },
    (value) => dailyBriefSchema.parse(value),
  );

  if (!result.ok) {
    const fallback = briefFromData(`Groq ranking unavailable: ${result.reason}`);
    return fallback;
  }

  return {
    source: "groq",
    model: result.model,
    note: "AI ranking of verified engine output. Rankings are ordered by expected value, confidence and data quality.",
    ranked: result.data.ranked_opportunities.map((row) => ({
      fixture: row.fixture,
      market: row.market,
      selection: row.selection,
      odds: row.odds,
      expectedValue: row.expected_value,
      confidence: row.confidence,
      rationale: row.rationale,
      risks: row.risks,
    })),
    potential: result.data.potential_opportunities,
    avoid: result.data.avoid_list,
    insufficientData: result.data.insufficient_data,
    overallReport: result.data.overall_report,
    generatedAt: new Date().toISOString(),
  };
}

export interface BettingInstructions {
  source: "groq" | "template";
  note: string;
  instructions: {
    fixture: string;
    market: string;
    selection: string;
    minimumOdds: number;
    observedOdds: number | null;
    dataTimestamp: string;
    whyQualified: string;
    riskFactors: string[];
    invalidatingConditions: string[];
  }[];
  couponNote: string;
}

export function templateInstructions(coupon: CouponResult, rows: RecommendationView[]): BettingInstructions {
  const lookup = new Map(rows.map((row) => [`${row.fixtureId}|${row.market}|${row.selection}|${row.line ?? "na"}`, row]));

  return {
    source: "template",
    note: "Generated from the stored model output.",
    instructions: coupon.legs.map((leg) => {
      const row = lookup.get(`${leg.fixtureId}|${leg.market}|${leg.selection}|${leg.line ?? "na"}`);
      return {
        fixture: `${leg.fixture} (${leg.competition})`,
        market: leg.marketName,
        selection: leg.label,
        minimumOdds: Math.round(leg.odds * 0.97 * 100) / 100,
        observedOdds: leg.odds,
        dataTimestamp: row?.oddsCapturedAt ?? "unknown",
        whyQualified:
          `Model probability ${fmtPct(leg.probability)} against the de-vigged market probability; ` +
          `expected value ${((leg.expectedValue ?? 0) * 100).toFixed(1)}% at ${leg.odds.toFixed(2)}.`,
        riskFactors: row?.notes.length ? row.notes : ["No additional model notes were recorded."],
        invalidatingConditions: [
          `Odds fall below ${(Math.round(leg.odds * 0.97 * 100) / 100).toFixed(2)}.`,
          "Confirmed team news contradicts the modelled lineup assumptions.",
          "The price is older than the freshness window when you stake.",
        ],
      };
    }),
    couponNote:
      coupon.combinedProbability === null
        ? "This coupon mixes selections from the same fixture. Those outcomes are correlated, so no combined probability is published."
        : `Independently combined probability ${fmtPct(coupon.combinedProbability)} at combined odds ${coupon.combinedOdds.toFixed(2)}. A high payout is not a guarantee.`,
  };
}

export async function generateBettingInstructions(
  coupon: CouponResult,
  rows: RecommendationView[],
): Promise<BettingInstructions> {
  const fallback = templateInstructions(coupon, rows);
  if (!isGroqConfigured() || coupon.legs.length === 0) {
    return fallback;
  }

  const result = await groqStructured(
    {
      system: BETTING_INSTRUCTIONS_PROMPT,
      user: JSON.stringify(
        {
          legs: coupon.legs,
          combined_odds: coupon.combinedOdds,
          combined_probability: coupon.combinedProbability,
          warnings: coupon.warnings,
        },
        null,
        2,
      ),
      schemaName: "betting_instructions",
      jsonSchema: BETTING_INSTRUCTIONS_JSON_SCHEMA,
      maxTokens: 1600,
    },
    (value) => bettingInstructionsSchema.parse(value),
  );

  if (!result.ok) return fallback;

  return {
    source: "groq",
    note: "AI instructions derived from the verified stored prices.",
    instructions: result.data.instructions.map((instruction) => ({
      fixture: instruction.fixture,
      market: instruction.market,
      selection: instruction.selection,
      minimumOdds: instruction.minimum_odds,
      observedOdds: instruction.observed_odds,
      dataTimestamp: instruction.data_timestamp,
      whyQualified: instruction.why_qualified,
      riskFactors: instruction.risk_factors,
      invalidatingConditions: instruction.invalidating_conditions,
    })),
    couponNote: result.data.coupon_note || fallback.couponNote,
  };
}

export { GROQ_MODEL };
