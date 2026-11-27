/**
 * API-Football (API-Sports) adapter — v3.football.api-sports.io.
 *
 * Auth: `x-apisports-key`. Quota is reported per minute and per day in the response headers,
 * which `providerFetch` records so the chain stops calling this key before it is blocked.
 *
 * Identifier conventions (so any provider's ids can coexist in one database):
 *   competition: `af:<leagueId>:<season>`
 *   team:        `af-team:<id>`
 *   fixture:     `af-fixture:<id>`
 */

import type {
  Competition,
  CompetitionCoverage,
  Fixture,
  HistoricalMatch,
  MarketKey,
  OddsSnapshot,
  Team,
  TeamStatisticsSnapshot,
} from "@/lib/domain/types";
import { PROVIDER_CATALOG } from "./catalog";
import { ProviderFailure } from "./errors";
import { providerFetch } from "./http";
import { currentKey } from "./limits";
import type { FixtureReference, FootballProvider, OddsProvider, ProviderResult } from "./types";

const BASE_URL = process.env.API_FOOTBALL_BASE_URL ?? "https://v3.football.api-sports.io";
const PROVIDER_ID = "api-football";
const ODDS_PROVIDER_ID = "api-football-odds";

interface AfEnvelope<T> {
  response?: T[];
  errors?: Record<string, string> | unknown[];
  results?: number;
}

interface AfLeagueEntry {
  league: { id: number; name: string; type?: string; country?: string; season?: number };
  country?: { name?: string; code?: string | null };
  seasons?: {
    year: number;
    current?: boolean;
    coverage?: {
      odds?: boolean;
      fixtures?: { lineups?: boolean; statistics_fixtures?: boolean };
    };
  }[];
}

interface AfFixtureEntry {
  fixture: {
    id: number;
    date: string;
    status?: { short?: string };
    venue?: { name?: string | null };
  };
  league: { id: number; name: string; country?: string; season: number };
  teams: {
    home: { id: number; name: string };
    away: { id: number; name: string };
  };
  goals?: { home: number | null; away: number | null };
}

const FINISHED = new Set(["FT", "AET", "PEN"]);
const LIVE = new Set(["1H", "2H", "HT", "ET", "BT", "P", "LIVE"]);
const OFF = new Set(["PST", "CANC", "ABD", "AWD", "WO"]);

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function assertNoErrors(operation: string, envelope: AfEnvelope<unknown>): void {
  const errors = envelope.errors;
  if (!errors) return;
  const messages = Array.isArray(errors) ? [] : Object.values(errors).filter((value) => Boolean(value));
  if (messages.length === 0) return;
  const joined = messages.join("; ");
  throw new ProviderFailure({
    providerId: PROVIDER_ID,
    operation,
    kind: /rate|limit|quota/i.test(joined) ? "rate_limit" : "invalid_request",
    detail: joined,
  });
}

function coverageOf(
  flags: { odds: boolean; lineups: boolean; statistics: boolean },
): CompetitionCoverage {
  const level = flags.odds && flags.lineups && flags.statistics ? "A" : flags.odds || flags.lineups ? "B" : "C";
  return {
    fixtures: true,
    historicalResults: true,
    teamStatistics: flags.statistics,
    expectedGoals: false,
    lineups: flags.lineups,
    injuries: false,
    odds: flags.odds,
    corners: false,
    cards: false,
    level,
  };
}

export function parseAfCompetitionId(value: string): { leagueId: number; season: number } | null {
  const parts = value.split(":");
  if (parts.length !== 3 || parts[0] !== "af") return null;
  const leagueId = Number.parseInt(parts[1] ?? "", 10);
  const season = Number.parseInt(parts[2] ?? "", 10);
  if (!Number.isFinite(leagueId) || !Number.isFinite(season)) return null;
  return { leagueId, season };
}

function mapFixture(entry: AfFixtureEntry): Fixture {
  const short = entry.fixture.status?.short ?? "NS";
  const status: Fixture["status"] = FINISHED.has(short)
    ? "finished"
    : LIVE.has(short)
      ? "live"
      : OFF.has(short)
        ? "postponed"
        : "scheduled";
  return {
    id: `af-fixture:${entry.fixture.id}`,
    competitionId: `af:${entry.league.id}:${entry.league.season}`,
    seasonId: String(entry.league.season),
    homeTeamId: `af-team:${entry.teams.home.id}`,
    awayTeamId: `af-team:${entry.teams.away.id}`,
    kickoffAt: new Date(entry.fixture.date).toISOString(),
    status,
    homeScore: entry.goals?.home ?? null,
    awayScore: entry.goals?.away ?? null,
    venue: entry.fixture.venue?.name ?? null,
    externalIds: { "api-football": String(entry.fixture.id) },
  };
}

function mapResults(entries: AfFixtureEntry[]): HistoricalMatch[] {
  return entries
    .filter((entry) => entry.goals?.home !== null && entry.goals?.away !== null)
    .filter((entry) => FINISHED.has(entry.fixture.status?.short ?? ""))
    .map((entry) => ({
      id: `af-fixture:${entry.fixture.id}`,
      competitionId: `af:${entry.league.id}:${entry.league.season}`,
      seasonId: String(entry.league.season),
      homeTeamId: `af-team:${entry.teams.home.id}`,
      awayTeamId: `af-team:${entry.teams.away.id}`,
      kickoffAt: new Date(entry.fixture.date).toISOString(),
      homeGoals: entry.goals?.home ?? 0,
      awayGoals: entry.goals?.away ?? 0,
    }));
}

export function createApiFootballProvider(apiKeys: readonly string[]): FootballProvider {
  const meta = PROVIDER_CATALOG["api-football"];

  async function get<T>(operation: string, path: string): Promise<T[]> {
    const response = await providerFetch({
      providerId: PROVIDER_ID,
      operation,
      url: `${BASE_URL}${path}`,
      headers: { "x-apisports-key": currentKey(PROVIDER_ID, apiKeys) },
    });
    const envelope = response.body as AfEnvelope<T>;
    assertNoErrors(operation, envelope);
    return Array.isArray(envelope.response) ? envelope.response : [];
  }

  async function fetchFixtures(from: Date, to: Date): Promise<AfFixtureEntry[]> {
    return get<AfFixtureEntry>(
      "getFixtures",
      `/fixtures?from=${isoDate(from)}&to=${isoDate(to)}&timezone=UTC`,
    );
  }

  return {
    id: meta.id,
    displayName: meta.name,
    async getCompetitions(): Promise<ProviderResult<Competition[]>> {
      const entries = await get<AfLeagueEntry>("getCompetitions", "/leagues?current=true");
      const competitions = entries
        .map((entry): Competition => {
          const season = entry.seasons?.find((candidate) => candidate.current) ?? entry.seasons?.[0];
          const flags = {
            odds: Boolean(season?.coverage?.odds),
            lineups: Boolean(season?.coverage?.fixtures?.lineups),
            statistics: Boolean(season?.coverage?.fixtures?.statistics_fixtures),
          };
          const year = season?.year ?? entry.league.season ?? new Date().getUTCFullYear();
          return {
            id: `af:${entry.league.id}:${year}`,
            name: entry.league.name,
            country: entry.country?.name ?? entry.league.country ?? "Unknown",
            countryCode: entry.country?.code ?? "",
            seasonId: String(year),
            seasonName: String(year),
            coverage: coverageOf(flags),
          };
        })
        .filter((competition) => competition.coverage.fixtures);
      return { data: competitions, source: PROVIDER_ID, fetchedAt: new Date().toISOString(), requestsUsed: 1 };
    },

    async getTeams(competitionId: string): Promise<ProviderResult<Team[]>> {
      const parsed = parseAfCompetitionId(competitionId);
      if (!parsed) {
        throw new ProviderFailure({
          providerId: PROVIDER_ID,
          operation: "getTeams",
          kind: "invalid_request",
          detail: `competitionId ${competitionId} is not an af:<leagueId>:<season> reference`,
        });
      }
      const entries = await get<{ team: { id: number; name: string; country?: string | null } }>(
        "getTeams",
        `/teams?league=${parsed.leagueId}&season=${parsed.season}`,
      );
      return {
        data: entries.map((entry) => ({
          id: `af-team:${entry.team.id}`,
          name: entry.team.name,
          shortName: entry.team.name,
          country: entry.team.country ?? "",
        })),
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: 1,
      };
    },

    async getFixtures(from: Date, to: Date): Promise<ProviderResult<Fixture[]>> {
      const entries = await fetchFixtures(from, to);
      return {
        data: entries.map(mapFixture),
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
          detail: "missing fixture id",
        });
      }
      const entries = await get<AfFixtureEntry>("getFixture", `/fixtures?id=${encodeURIComponent(id)}`);
      const [entry] = entries;
      return {
        data: entry ? mapFixture(entry) : null,
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: 1,
      };
    },

    async getTeamStatistics(teamId: string): Promise<ProviderResult<TeamStatisticsSnapshot | null>> {
      const id = teamId.includes(":") ? teamId.split(":").pop() : teamId;
      const entries = await get<AfFixtureEntry>("getTeamStatistics", `/fixtures?team=${encodeURIComponent(id ?? "")}&last=20`);
      const settled = entries.filter(
        (entry) => FINISHED.has(entry.fixture.status?.short ?? "") && entry.goals?.home !== null && entry.goals?.away !== null,
      );
      if (settled.length === 0) {
        return { data: null, source: PROVIDER_ID, fetchedAt: new Date().toISOString(), requestsUsed: 1 };
      }
      const target = teamId;
      let goalsFor = 0;
      let goalsAgainst = 0;
      for (const entry of settled) {
        const isHome = `af-team:${entry.teams.home.id}` === target;
        goalsFor += (isHome ? entry.goals?.home : entry.goals?.away) ?? 0;
        goalsAgainst += (isHome ? entry.goals?.away : entry.goals?.home) ?? 0;
      }
      return {
        data: {
          teamId,
          matchesPlayed: settled.length,
          goalsFor,
          goalsAgainst,
          goalsForPerGame: goalsFor / settled.length,
          goalsAgainstPerGame: goalsAgainst / settled.length,
          source: PROVIDER_ID,
          asOf: new Date().toISOString(),
        },
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: 1,
      };
    },

    async getResults(from: Date, to: Date): Promise<ProviderResult<HistoricalMatch[]>> {
      const entries = await fetchFixtures(from, to);
      return {
        data: mapResults(entries),
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: 1,
      };
    },

    async getLineups(fixtureId: string): Promise<ProviderResult<unknown[]>> {
      const id = fixtureId.includes(":") ? fixtureId.split(":").pop() : fixtureId;
      const entries = await get<unknown>("getLineups", `/fixtures/lineups?fixture=${encodeURIComponent(id ?? "")}`);
      return { data: entries, source: PROVIDER_ID, fetchedAt: new Date().toISOString(), requestsUsed: 1 };
    },
  };
}

interface AfOddsEntry {
  fixture: { id: number };
  bookmakers?: {
    id?: number;
    name: string;
    bets?: { id?: number; name: string; values?: { value: string; odd: string }[] }[];
  }[];
}

/** Maps a bookmaker bet name onto a modelled market and selection. Unknown bets are skipped. */
export function mapAfMarket(betName: string): { market: MarketKey; line: number | null } | null {
  const name = betName.toLowerCase();
  if (name.includes("match winner") || name === "1x2") return { market: "1x2", line: null };
  if (name.includes("double chance")) return { market: "double_chance", line: null };
  if (name.includes("both teams score") || name.includes("both teams to score")) return { market: "btts", line: null };
  if (name.includes("goals over/under")) return { market: "over_under", line: null };
  if (name.includes("asian handicap")) return { market: "asian_handicap", line: null };
  return null;
}

export function mapBookmakerSelection(
  market: MarketKey,
  value: string,
): { selection: string; line: number | null } | null {
  const text = value.trim().toLowerCase();
  if (market === "1x2" || market === "double_chance") {
    if (text === "home") return { selection: market === "1x2" ? "home" : "home_or_draw", line: null };
    if (text === "draw") return { selection: market === "1x2" ? "draw" : "draw_or_away", line: null };
    if (text === "away") return { selection: market === "1x2" ? "away" : "home_or_away", line: null };
    if (text === "home/draw") return { selection: "home_or_draw", line: null };
    if (text === "home/away") return { selection: "home_or_away", line: null };
    if (text === "draw/away") return { selection: "draw_or_away", line: null };
    return null;
  }
  if (market === "btts") {
    if (text === "yes") return { selection: "yes", line: null };
    if (text === "no") return { selection: "no", line: null };
    return null;
  }
  const overUnder = /^((?:over|under))\s*([0-9]+(?:\.[0-9]+)?)$/.exec(text);
  if (overUnder) {
    const line = Number.parseFloat(overUnder[2] ?? "");
    if (!Number.isFinite(line)) return null;
    return { selection: overUnder[1] ?? "", line };
  }
  const handicap = /^((?:home|away))\s*([+-][0-9]+(?:\.[0-9]+)?)$/.exec(text);
  if (handicap && market === "asian_handicap") {
    const line = Number.parseFloat(handicap[2] ?? "");
    if (!Number.isFinite(line)) return null;
    return { selection: `handicap_${handicap[1]}_${line}`, line };
  }
  return null;
}

export function createApiFootballOddsProvider(apiKeys: readonly string[]): OddsProvider {
  const meta = PROVIDER_CATALOG["api-football-odds"];

  async function getOddsFor(ref: FixtureReference): Promise<OddsSnapshot[]> {
    if (!ref.apiFootballId) {
      throw new ProviderFailure({
        providerId: ODDS_PROVIDER_ID,
        operation: "getOdds",
        kind: "unsupported",
        detail: "fixture reference has no apiFootballId (resolve provider ids during ingestion)",
      });
    }
    const response = await providerFetch({
      providerId: ODDS_PROVIDER_ID,
      operation: "getOdds",
      url: `${BASE_URL}/odds?fixture=${encodeURIComponent(ref.apiFootballId)}`,
      headers: { "x-apisports-key": currentKey(ODDS_PROVIDER_ID, apiKeys) },
    });
    const envelope = response.body as AfEnvelope<AfOddsEntry>;
    assertNoErrors("getOdds", envelope);
    const capturedAt = new Date().toISOString();
    const snapshots: OddsSnapshot[] = [];
    for (const entry of envelope.response ?? []) {
      for (const bookmaker of entry.bookmakers ?? []) {
        for (const bet of bookmaker.bets ?? []) {
          const mapped = mapAfMarket(bet.name);
          if (!mapped) continue;
          for (const value of bet.values ?? []) {
            const selection = mapBookmakerSelection(mapped.market, value.value);
            const price = Number.parseFloat(value.odd);
            if (!selection || !Number.isFinite(price) || price <= 1) continue;
            snapshots.push({
              id: `${ODDS_PROVIDER_ID}:${entry.fixture.id}:${bookmaker.name}:${mapped.market}:${selection.selection}:${selection.line ?? "na"}`,
              fixtureId: ref.fixtureId,
              bookmaker: bookmaker.name,
              market: mapped.market,
              selection: selection.selection,
              line: selection.line,
              oddsDecimal: price,
              capturedAt,
              source: ODDS_PROVIDER_ID,
              isVerified: false,
              isSuspended: false,
            });
          }
        }
      }
    }
    return snapshots;
  }

  return {
    id: meta.id,
    displayName: meta.name,
    async getOdds(ref: FixtureReference): Promise<ProviderResult<OddsSnapshot[]>> {
      return { data: await getOddsFor(ref), source: ODDS_PROVIDER_ID, fetchedAt: new Date().toISOString(), requestsUsed: 1 };
    },
    async getMarketOdds(ref: FixtureReference, market: MarketKey): Promise<ProviderResult<OddsSnapshot[]>> {
      const data = (await getOddsFor(ref)).filter((snapshot) => snapshot.market === market);
      return { data, source: ODDS_PROVIDER_ID, fetchedAt: new Date().toISOString(), requestsUsed: 1 };
    },
  };
}
