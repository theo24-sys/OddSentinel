/**
 * Provider adapters.
 *
 * The prediction engine only ever sees these interfaces, so swapping API-Football for
 * Sportmonks, or The Odds API for a bookmaker feed, is an adapter change. Nothing above this
 * layer knows which upstream API answered a request.
 */

import type {
  Competition,
  Fixture,
  HistoricalMatch,
  MarketKey,
  OddsSnapshot,
  Team,
  TeamStatisticsSnapshot,
} from "@/lib/domain/types";
import type { ProviderFailureKind } from "./errors";

/**
 * Provider-native identifiers for one fixture. Different APIs use different keys for the same
 * match, so ingestion resolves them once and every downstream call reuses the reference.
 */
export interface FixtureReference {
  fixtureId: string;
  apiFootballId?: string;
  sportmonksId?: string;
  footballDataId?: string;
  oddsApiEventId?: string;
  oddsApiSportKey?: string;
}

export interface ProviderAttempt {
  providerId: string;
  providerName: string;
  outcome: "success" | "failed" | "skipped";
  durationMs: number;
  failureKind?: ProviderFailureKind;
  detail?: string;
}

export interface ProviderResult<T> {
  data: T;
  source: string;
  fetchedAt: string;
  /** Provider usage units consumed by this call, when the provider reports them. */
  requestsUsed: number;
  /** Which APIs were tried, in order, and what happened to each. */
  attempts?: ProviderAttempt[];
  /** True when the winning provider was not the first choice. */
  degraded?: boolean;
}

export interface FootballProvider {
  readonly id: string;
  readonly displayName: string;
  getCompetitions(): Promise<ProviderResult<Competition[]>>;
  getTeams(competitionId: string): Promise<ProviderResult<Team[]>>;
  getFixtures(from: Date, to: Date): Promise<ProviderResult<Fixture[]>>;
  getFixture(externalId: string): Promise<ProviderResult<Fixture | null>>;
  getTeamStatistics(teamId: string): Promise<ProviderResult<TeamStatisticsSnapshot | null>>;
  getResults(from: Date, to: Date): Promise<ProviderResult<HistoricalMatch[]>>;
  getLineups(fixtureId: string): Promise<ProviderResult<unknown[]>>;
}

export interface OddsProvider {
  readonly id: string;
  readonly displayName: string;
  getOdds(ref: FixtureReference): Promise<ProviderResult<OddsSnapshot[]>>;
  getMarketOdds(ref: FixtureReference, market: MarketKey): Promise<ProviderResult<OddsSnapshot[]>>;
}

export function providerError(providerId: string, operation: string, status: number, detail: string): Error {
  return new Error(`[${providerId}] ${operation} failed with status ${status}: ${detail}`);
}
