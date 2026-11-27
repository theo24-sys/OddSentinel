/**
 * Engine configuration. Defaults are documented in docs/prediction-methodology.md and
 * can be overridden by environment variables where that is safe.
 */

export interface EngineConfig {
  /** Recency half-life for the strength fit, in days. */
  halfLifeDays: number;
  /** Shrinkage prior in weighted matches when fitting attack/defence. */
  priorMatches: number;
  /** Highest scoreline index kept in the matrix. */
  maxGoals: number;
  /** Fixed Dixon-Coles rho, or null to fit it per competition. */
  rhoOverride: number | null;
  /** Weight given to the no-vig market probability when blending (0 = pure model). */
  marketBlend: number;
  /** Minimum expected value for POTENTIAL_VALUE. */
  minExpectedValue: number;
  /** Minimum expected value for STRONG_VALUE. */
  strongExpectedValue: number;
  /** Minimum absolute edge over the de-vigged price for POTENTIAL_VALUE. */
  minEdgePotential: number;
  /** Minimum absolute edge over the de-vigged price for STRONG_VALUE. */
  minEdgeStrong: number;
  /**
   * Multiplier on the model's standard error. The required edge is at least this many
   * standard errors, so a 2-point edge on a 20-match sample is not sold as value.
   */
  uncertaintyMultiplier: number;
  /** Odds older than this are treated as stale. */
  maxOddsAgeMinutes: number;
  /** Below this data-quality score no recommendation is published. */
  minDataQuality: number;
  /** Below this confidence no recommendation is published. */
  minConfidence: number;
  /** Model identifier recorded with every prediction. */
  modelVersion: string;
}

function readNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function readRho(): number | null {
  const raw = process.env.ENGINE_RHO;
  if (!raw || raw === "auto") return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  halfLifeDays: readNumber("ENGINE_HALF_LIFE_DAYS", 180),
  priorMatches: 4,
  maxGoals: 8,
  rhoOverride: readRho(),
  marketBlend: readNumber("ENGINE_MARKET_BLEND", 0.15),
  minExpectedValue: 0.02,
  strongExpectedValue: 0.05,
  minEdgePotential: 0.02,
  minEdgeStrong: 0.035,
  uncertaintyMultiplier: 1,
  maxOddsAgeMinutes: 180,
  minDataQuality: 0.55,
  minConfidence: 0.4,
  modelVersion: "dc-poisson-elo-0.1.0",
};

export function engineConfig(overrides: Partial<EngineConfig> = {}): EngineConfig {
  return { ...DEFAULT_ENGINE_CONFIG, ...overrides };
}
