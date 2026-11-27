/**
 * football-data.org v4 adapter — api.football-data.org/v4.
 *
 * Auth: `X-Auth-Token`. The free tier allows 10 requests/minute and caps date ranges on
 * `/matches`, so callers should request compact windows (the ingestion job does).
 *
 * Identifier conventions:
 *   competition: `fd:<competitionId>:<season>`
 *   team:        `fd-team:<id>`
 *   fixture:     `fd-match:<id>`
 */

import type {
  Competition,
  CompetitionCoverage,
  Fixture,
  HistoricalMatch,
  Team,
  TeamStatisticsSnapshot,
} from "@/lib/domain/types";
import { PROVIDER_CATALOG } from "./catalog";
import { ProviderFailure } from "./errors";
import { providerFetch } from "./http";
import { currentKey } from "./limits";
import type { FootballProvider, ProviderResult } from "./types";

const BASE_URL = process.env.FOOTBALL_DATA_BASE_URL ?? "https://api.football-data.org/v4";
const PROVIDER_ID = "football-data";

interface FdCompetition {
  id: number;
  code?: string | null;
  name: string;
  area?: { name?: string; code?: string | null };
  currentSeason?: { id: number; startDate?: string; endDate?: string };
}

interface FdMatch {
  id: number;
  utcDate: string;
  status: string;
  competition?: { id: number; name?: string };
  season?: { id: number };
  homeTeam: { id: number; name: string; shortName?: string };
  awayTeam: { id: number; name: string; shortName?: string };
  score?: { fullTime?: { home: number | null; away: number | null } };
  venue?: string | null;
}

const FINISHED = new Set(["FINISHED", "AWARDED"]);
const LIVE = new Set(["IN_PLAY", "PAUSED"]);
const OFF = new Set(["POSTPONED", "SUSPENDED", "CANCELLED"]);

function coverage(hasHistory: boolean): CompetitionCoverage {
  return {
    fixtures: true,
    historicalResults: hasHistory,
    teamStatistics: hasHistory,
    expectedGoals: false,
    lineups: false,
    injuries: false,
    odds: false,
    corners: false,
    cards: false,
    level: "C",
  };
}

function statusOf(value: string): Fixture["status"] {
  if (FINISHED.has(value)) return "finished";
  if (LIVE.has(value)) return "live";
  if (OFF.has(value)) return "postponed";
  return "scheduled";
}

function mapFixture(entry: FdMatch): Fixture {
  const season = entry.season?.id ?? 0;
  return {
    id: `fd-match:${entry.id}`,
    competitionId: `fd:${entry.competition?.id ?? 0}:${season}`,
    seasonId: String(season),
    homeTeamId: `fd-team:${entry.homeTeam.id}`,
    awayTeamId: `fd-team:${entry.awayTeam.id}`,
    kickoffAt: new Date(entry.utcDate).toISOString(),
    status: statusOf(entry.status),
    homeScore: entry.score?.fullTime?.home ?? null,
    awayScore: entry.score?.fullTime?.away ?? null,
    venue: entry.venue ?? null,
    externalIds: { "football-data": String(entry.id) },
  };
}

export function createFootballDataProvider(tokens: readonly string[]): FootballProvider {
  const meta = PROVIDER_CATALOG["football-data"];

  async function get<T>(operation: string, path: string): Promise<T> {
    const response = await providerFetch({
      providerId: PROVIDER_ID,
      operation,
      url: `${BASE_URL}${path}`,
      headers: { "X-Auth-Token": currentKey(PROVIDER_ID, tokens) },
    });
    return response.body as T;
  }

  return {
    id: meta.id,
    displayName: meta.name,
    async getCompetitions(): Promise<ProviderResult<Competition[]>> {
      const body = await get<{ competitions?: FdCompetition[] }>("getCompetitions", "/competitions");
      return {
        data: (body.competitions ?? []).map((competition) => ({
          id: `fd:${competition.id}:${competition.currentSeason?.id ?? 0}`,
          name: competition.name,
          country: competition.area?.name ?? "Unknown",
          countryCode: competition.area?.code ?? competition.code ?? "",
          seasonId: String(competition.currentSeason?.id ?? 0),
          seasonName: competition.currentSeason?.id ? String(competition.currentSeason.id) : "",
          coverage: coverage(Boolean(competition.currentSeason?.id)),
        })),
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: 1,
      };
    },

    async getTeams(competitionId: string): Promise<ProviderResult<Team[]>> {
      const [, id, season] = competitionId.split(":");
      if (!id) {
        throw new ProviderFailure({
          providerId: PROVIDER_ID,
          operation: "getTeams",
          kind: "invalid_request",
          detail: `competitionId ${competitionId} is not an fd:<competitionId>:<season> reference`,
        });
      }
      const query = season ? `?season=${encodeURIComponent(season)}` : "";
      const body = await get<{ teams?: { id: number; name: string; shortName?: string; area?: { name?: string } }[] }>(
        "getTeams",
        `/competitions/${encodeURIComponent(id)}/teams${query}`,
      );
      return {
        data: (body.teams ?? []).map((team) => ({
          id: `fd-team:${team.id}`,
          name: team.name,
          shortName: team.shortName ?? team.name,
          country: team.area?.name ?? "",
        })),
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: 1,
      };
    },

    async getFixtures(from: Date, to: Date): Promise<ProviderResult<Fixture[]>> {
      const body = await get<{ matches?: FdMatch[] }>(
        "getFixtures",
        `/matches?dateFrom=${from.toISOString().slice(0, 10)}&dateTo=${to.toISOString().slice(0, 10)}`,
      );
      return {
        data: (body.matches ?? []).map(mapFixture),
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: 1,
      };
    },

    async getFixture(externalId: string): Promise<ProviderResult<Fixture | null>> {
      const id = externalId.includes(":") ? externalId.split(":").pop() : externalId;
      if (!id) {
        throw new ProviderFailure({
          providerId: PROVIDER_ID,
          operation: "getFixture",
          kind: "invalid_request",
          detail: "missing match id",
        });
      }
      const match = await get<FdMatch | null>("getFixture", `/matches/${encodeURIComponent(id)}`);
      return {
        data: match && match.id ? mapFixture(match) : null,
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: 1,
      };
    },

    async getTeamStatistics(teamId: string): Promise<ProviderResult<TeamStatisticsSnapshot | null>> {
      const id = teamId.includes(":") ? teamId.split(":").pop() : teamId;
      const body = await get<{ matches?: FdMatch[] }>(
        "getTeamStatistics",
        `/teams/${encodeURIComponent(id ?? "")}/matches?status=FINISHED&limit=20`,
      );
      const matches = (body.matches ?? []).filter(
        (match) => match.score?.fullTime?.home !== null && match.score?.fullTime?.away !== null,
      );
      if (matches.length === 0) {
        return { data: null, source: PROVIDER_ID, fetchedAt: new Date().toISOString(), requestsUsed: 1 };
      }
      let goalsFor = 0;
      let goalsAgainst = 0;
      for (const match of matches) {
        const isHome = `fd-team:${match.homeTeam.id}` === teamId;
        goalsFor += (isHome ? match.score?.fullTime?.home : match.score?.fullTime?.away) ?? 0;
        goalsAgainst += (isHome ? match.score?.fullTime?.away : match.score?.fullTime?.home) ?? 0;
      }
      return {
        data: {
          teamId,
          matchesPlayed: matches.length,
          goalsFor,
          goalsAgainst,
          goalsForPerGame: goalsFor / matches.length,
          goalsAgainstPerGame: goalsAgainst / matches.length,
          source: PROVIDER_ID,
          asOf: new Date().toISOString(),
        },
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: 1,
      };
    },

    async getResults(from: Date, to: Date): Promise<ProviderResult<HistoricalMatch[]>> {
      const body = await get<{ matches?: FdMatch[] }>(
        "getResults",
        `/matches?dateFrom=${from.toISOString().slice(0, 10)}&dateTo=${to.toISOString().slice(0, 10)}&status=FINISHED`,
      );
      const rows: HistoricalMatch[] = [];
      for (const match of body.matches ?? []) {
        const home = match.score?.fullTime?.home;
        const away = match.score?.fullTime?.away;
        if (home === null || away === null || home === undefined || away === undefined) continue;
        if (!FINISHED.has(match.status)) continue;
        rows.push({
          id: `fd-match:${match.id}`,
          competitionId: `fd:${match.competition?.id ?? 0}:${match.season?.id ?? 0}`,
          seasonId: String(match.season?.id ?? 0),
          homeTeamId: `fd-team:${match.homeTeam.id}`,
          awayTeamId: `fd-team:${match.awayTeam.id}`,
          kickoffAt: new Date(match.utcDate).toISOString(),
          homeGoals: home,
          awayGoals: away,
        });
      }
      return {
        data: rows,
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: 1,
      };
    },

    async getLineups(): Promise<ProviderResult<unknown[]>> {
      throw new ProviderFailure({
        providerId: PROVIDER_ID,
        operation: "getLineups",
        kind: "unsupported",
        detail: "lineups are not part of the football-data.org v4 free feed",
      });
    },
  };
}
