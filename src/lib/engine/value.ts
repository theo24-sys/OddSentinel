/**
 * Pricing, value and recommendation classification.
 *
 * The rules encoded here are the difference between publishing a probability and
 * claiming value. No recommendation is produced without a fresh, valid price, adequate
 * data quality and adequate model confidence.
 */

import type { CoverageLevel, RecommendationStatus } from "@/lib/domain/types";
import type { EngineConfig } from "./config";
import type { HandicapOutcome } from "./markets";

export function impliedProbability(decimalOdds: number): number {
  return decimalOdds > 1 ? 1 / decimalOdds : 0;
}

/** Sum of the raw implied probabilities, i.e. 1 + the bookmaker margin. */
export function overround(decimalOdds: number[]): number {
  return decimalOdds.reduce((total, odds) => total + impliedProbability(odds), 0);
}

/** Proportional (normalised) de-vig. Returns probabilities summing to 1. */
export function noVigProbabilities(decimalOdds: number[]): number[] {
  const raw = decimalOdds.map(impliedProbability);
  const total = raw.reduce((sum, value) => sum + value, 0);
  if (!(total > 0)) return raw.map(() => 0);
  return raw.map((value) => value / total);
}

export function fairOdds(probability: number): number {
  if (!(probability > 0)) return Number.POSITIVE_INFINITY;
  return 1 / probability;
}

export function expectedValue(probability: number, decimalOdds: number): number {
  return probability * decimalOdds - 1;
}

/**
 * Settlement-aware value for Asian handicap: a push returns the stake, so it neither
 * wins nor loses and must not be counted as a loss.
 */
export function asianHandicapExpectedValue(outcome: HandicapOutcome, decimalOdds: number): number {
  return outcome.win * (decimalOdds - 1) - outcome.lose;
}

/** Conditional probability used for display and fair-odds pricing, push removed. */
export function handicapConditionalProbability(outcome: HandicapOutcome): number {
  const decisive = outcome.win + outcome.lose;
  if (!(decisive > 0)) return 0;
  return outcome.win / decisive;
}

/**
 * Standard error of a model probability estimated from `sampleSize` effective matches.
 * This is the uncertainty the edge has to clear before it can be presented as value.
 */
export function probabilityStandardError(probability: number, sampleSize: number): number {
  const n = Math.max(sampleSize, 1);
  return Math.sqrt(Math.max(probability * (1 - probability), 1e-6) / n);
}

export function requiredEdge(
  probability: number,
  sampleSize: number,
  config: EngineConfig,
  strong = false,
): number {
  const uncertainty = config.uncertaintyMultiplier * probabilityStandardError(probability, sampleSize);
  const floor = strong ? config.minEdgeStrong : config.minEdgePotential;
  return Math.max(floor, strong ? uncertainty * 1.5 : uncertainty);
}

export function oddsAgeMinutes(capturedAt: string, now: Date): number {
  const captured = new Date(capturedAt).getTime();
  if (!Number.isFinite(captured)) return Number.POSITIVE_INFINITY;
  return (now.getTime() - captured) / 60_000;
}

/**
 * Blend the model probability with the no-vig market probability. This is a deliberate,
 * documented calibration step: it dampens model overconfidence where the market is
 * efficient. It never overrides the model, it shrinks it toward the price.
 */
export function blendWithMarket(modelProbability: number, marketProbability: number, weight: number): number {
  const w = Math.min(Math.max(weight, 0), 0.6);
  const blended = modelProbability * (1 - w) + marketProbability * w;
  return Math.min(Math.max(blended, 0.001), 0.999);
}

export interface DataQualityInput {
  coverageLevel: CoverageLevel;
  homeSampleSize: number;
  awaySampleSize: number;
  hasHistoricalResults: boolean;
  hasOdds: boolean;
  hasLineupsOrNews: boolean;
}

export interface DataQualityResult {
  score: number;
  notes: string[];
}

const COVERAGE_BASE: Record<CoverageLevel, number> = { A: 1, B: 0.7, C: 0.35 };

export function dataQualityScore(input: DataQualityInput): DataQualityResult {
  const notes: string[] = [];
  const coverageBase = COVERAGE_BASE[input.coverageLevel];
  const smallestSample = Math.min(input.homeSampleSize, input.awaySampleSize);
  const sampleScore = Math.min(1, smallestSample / 15);

  if (input.coverageLevel === "C") {
    notes.push("Competition has limited provider coverage; recommendations are gated.");
  }
  if (smallestSample < 8) {
    notes.push(`Only ${smallestSample} historical matches available for one of the teams.`);
  }
  if (!input.hasHistoricalResults) {
    notes.push("No historical results for this competition.");
  }
  if (!input.hasOdds) {
    notes.push("No bookmaker price captured for this fixture.");
  }
  if (!input.hasLineupsOrNews) {
    notes.push("No lineup or injury data in the feed; team news is not modelled.");
  }

  const score =
    0.45 * coverageBase +
    0.3 * sampleScore +
    0.12 * (input.hasHistoricalResults ? 1 : 0.2) +
    0.08 * (input.hasOdds ? 1 : 0.4) +
    0.05 * (input.hasLineupsOrNews ? 1 : 0);

  return { score: Math.min(1, Math.max(0, score)), notes };
}

export interface ConfidenceInput {
  sampleScore: number;
  coverageLevel: CoverageLevel;
  /** 0..1 agreement between model and no-vig market price; 0.5 when unpriced. */
  agreement: number;
  marketFactor: number;
}

export function confidenceScore(input: ConfidenceInput): number {
  const base =
    0.4 * input.sampleScore + 0.3 * COVERAGE_BASE[input.coverageLevel] + 0.3 * input.agreement;
  return Math.min(1, Math.max(0, base * input.marketFactor));
}

export interface ClassifyInput {
  hasPrice: boolean;
  expectedValue: number | null;
  /** edge over the de-vigged market probability, when the full book was captured */
  edge?: number | null;
  confidence: number;
  dataQuality: number;
  oddsAgeMinutes: number | null;
  isSuspended: boolean;
  /** minimum edge that clears the model's own uncertainty, when it can be computed */
  edgeFloor?: number | null;
  config: EngineConfig;
}

export interface Classification {
  status: RecommendationStatus;
  reasons: string[];
}

export function classifySelection(input: ClassifyInput): Classification {
  if (input.isSuspended) {
    return { status: "SUSPENDED", reasons: ["Market suspended by the bookmaker."] };
  }
  if (input.dataQuality < input.config.minDataQuality) {
    return {
      status: "INSUFFICIENT_DATA",
      reasons: ["Data quality below the publication threshold for this competition."],
    };
  }
  if (!input.hasPrice || input.expectedValue === null) {
    return {
      status: "NEUTRAL",
      reasons: ["No valid price: probability is published without a value claim."],
    };
  }
  if (input.oddsAgeMinutes !== null && input.oddsAgeMinutes > input.config.maxOddsAgeMinutes) {
    return {
      status: "EXPIRED",
      reasons: [`Price is ${Math.round(input.oddsAgeMinutes)} minutes old.`],
    };
  }
  if (input.confidence < input.config.minConfidence) {
    return {
      status: "INSUFFICIENT_DATA",
      reasons: ["Model confidence below the publication threshold."],
    };
  }
  const edge = input.edge ?? null;
  const potentialFloor = Math.max(input.config.minEdgePotential, input.edgeFloor ?? 0);
  const strongFloor = Math.max(input.config.minEdgeStrong, (input.edgeFloor ?? 0) * 1.5);

  if (
    input.expectedValue >= input.config.strongExpectedValue &&
    input.confidence >= 0.55 &&
    (edge === null || edge >= strongFloor)
  ) {
    return {
      status: "STRONG_VALUE",
      reasons: ["Expected value clears the strong threshold with adequate confidence and edge."],
    };
  }
  if (input.expectedValue >= input.config.minExpectedValue && (edge === null || edge >= potentialFloor)) {
    return { status: "POTENTIAL_VALUE", reasons: ["Positive expected value with weaker evidence."] };
  }
  if (input.expectedValue >= input.config.minExpectedValue) {
    return {
      status: "NEUTRAL",
      reasons: ["Expected value is positive but the edge sits inside the model's uncertainty margin."],
    };
  }
  if (edge !== null && edge >= potentialFloor && input.expectedValue > -0.02) {
    return {
      status: "NEUTRAL",
      reasons: ["Edge is large enough to trust but the price still does not clear the value threshold."],
    };
  }
  if (input.expectedValue <= -0.02) {
    return { status: "AVOID", reasons: ["Negative expected value at the available price."] };
  }
  return { status: "NEUTRAL", reasons: ["No meaningful advantage over the market price."] };
}

export function isActionable(status: RecommendationStatus): boolean {
  return status === "STRONG_VALUE" || status === "POTENTIAL_VALUE";
}

/** Combined decimal odds for independent selections. */
export function combinedOdds(odds: number[]): number {
  return odds.reduce((product, value) => product * value, 1);
}

/** Combined probability only valid when selections are independent. */
export function combinedProbability(probabilities: number[]): number {
  return probabilities.reduce((product, value) => product * value, 1);
}

export function roi(stake: number, returned: number): number {
  if (!(stake > 0)) return 0;
  return (returned - stake) / stake;
}
