/**
 * ODDSINTEL domain types.
 *
 * These types are the contract between the four separated responsibilities:
 *   1. data acquisition (providers)
 *   2. mathematical prediction (engine)
 *   3. AI interpretation (Groq)
 *   4. recommendation publication
 *
 * Nothing in this file knows about Next.js, Supabase or Groq.
 */

export type IsoDateTime = string;

export type MarketKey =
  | "1x2"
  | "double_chance"
  | "over_under"
  | "btts"
  | "correct_score"
  | "team_totals"
  | "asian_handicap"
  | "european_handicap";

export type UnmodelledMarketKey = "first_half" | "corners" | "cards" | "player_props";

export type CoverageLevel = "A" | "B" | "C";

export type RecommendationStatus =
  | "STRONG_VALUE"
  | "POTENTIAL_VALUE"
  | "NEUTRAL"
  | "AVOID"
  | "INSUFFICIENT_DATA"
  | "EXPIRED"
  | "SUSPENDED";

export interface MarketDefinition {
  key: MarketKey;
  name: string;
  category: "result" | "goals" | "handicap";
  requiresLine: boolean;
}

export const SUPPORTED_MARKETS: readonly MarketDefinition[] = [
  { key: "1x2", name: "Match Result (1X2)", category: "result", requiresLine: false },
  { key: "double_chance", name: "Double Chance", category: "result", requiresLine: false },
  { key: "over_under", name: "Total Goals", category: "goals", requiresLine: true },
  { key: "btts", name: "Both Teams To Score", category: "goals", requiresLine: false },
  { key: "correct_score", name: "Correct Score", category: "goals", requiresLine: false },
  { key: "team_totals", name: "Team Total Goals", category: "goals", requiresLine: true },
  { key: "asian_handicap", name: "Asian Handicap", category: "handicap", requiresLine: true },
  { key: "european_handicap", name: "European Handicap", category: "handicap", requiresLine: true },
] as const;

/**
 * Markets the platform deliberately does not price yet. They are surfaced in the UI
 * as unsupported rather than being invented from the goal model.
 */
export const UNMODELLED_MARKETS: readonly { key: UnmodelledMarketKey; name: string; reason: string }[] = [
  {
    key: "first_half",
    name: "First Half Markets",
    reason: "Requires a separately trained half-time goal model; deriving it from the full-time matrix would be a guess.",
  },
  {
    key: "corners",
    name: "Corners",
    reason: "Requires corner-specific training data (team corner production and concession) and its own count model.",
  },
  {
    key: "cards",
    name: "Cards",
    reason: "Requires referee tendency and disciplinary data, which the current feed does not carry.",
  },
  {
    key: "player_props",
    name: "Player Props",
    reason: "Requires minutes, starting probability and role data. Without it the market stays unsupported.",
  },
] as const;

export interface CompetitionCoverage {
  fixtures: boolean;
  historicalResults: boolean;
  teamStatistics: boolean;
  expectedGoals: boolean;
  lineups: boolean;
  injuries: boolean;
  odds: boolean;
  corners: boolean;
  cards: boolean;
  level: CoverageLevel;
}

export interface Competition {
  id: string;
  name: string;
  country: string;
  countryCode: string;
  seasonId: string;
  seasonName: string;
  coverage: CompetitionCoverage;
}

export interface Season {
  id: string;
  competitionId: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
}

export interface Team {
  id: string;
  name: string;
  shortName: string;
  country: string;
}

export interface Fixture {
  id: string;
  competitionId: string;
  seasonId: string;
  homeTeamId: string;
  awayTeamId: string;
  kickoffAt: IsoDateTime;
  status: "scheduled" | "live" | "finished" | "postponed";
  homeScore: number | null;
  awayScore: number | null;
  venue: string | null;
  externalIds: Record<string, string>;
}

/** A settled historical match used only as training data. */
export interface HistoricalMatch {
  id: string;
  competitionId: string;
  seasonId: string;
  homeTeamId: string;
  awayTeamId: string;
  kickoffAt: IsoDateTime;
  homeGoals: number;
  awayGoals: number;
}

export interface OddsSnapshot {
  id: string;
  fixtureId: string;
  bookmaker: string;
  market: MarketKey;
  selection: string;
  line: number | null;
  oddsDecimal: number;
  capturedAt: IsoDateTime;
  source: string;
  isVerified: boolean;
  isSuspended: boolean;
}

export interface FormEntry {
  kickoffAt: IsoDateTime;
  opponentId: string;
  home: boolean;
  goalsFor: number;
  goalsAgainst: number;
  result: "W" | "D" | "L";
}

export interface FormSummary {
  matches: number;
  weightedPointsPerGame: number;
  weightedGoalsFor: number;
  weightedGoalsAgainst: number;
  results: FormEntry[];
}

export interface TeamStatisticsSnapshot {
  teamId: string;
  matchesPlayed: number;
  goalsFor: number;
  goalsAgainst: number;
  goalsForPerGame: number;
  goalsAgainstPerGame: number;
  source: string;
  asOf: IsoDateTime;
}
