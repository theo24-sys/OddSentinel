/**
 * Sportmonks Football v3 adapter — api.sportmonks.com/v3/football.
 *
 * Auth: `api_token` query parameter. Sportmonks reports its own rate limits in response headers,
 * which `providerFetch` reads.
 *
 * Identifier conventions:
 *   competition: `sm:<leagueId>:<seasonId>`
 *   team:        `sm-team:<id>`
 *   fixture:     `sm-fixture:<id>`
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

const BASE_URL = process.env.SPORTMONKS_BASE_URL ?? "https://api.sportmonks.com/v3/football";
const PROVIDER_ID = "sportmonks";
const ODDS_PROVIDER_ID = "sportmonks-odds";
const MAX_DATE_RANGE_DAYS = 100;
const DAY_MS = 86_400_000;
const FIXTURE_INCLUDE = "participants;league;state;scores";

interface SmEnvelope<T> {
  data?: T;
  meta?: { pagination?: { has_more?: boolean } };
}

interface SmLeague {
  id: number;
  name: string;
  country_id?: number;
  country?: { name?: string; code?: string | null };
  current_season?: { id: number; name?: string };
  teams?: SmTeam[];
}

interface SmTeam {
  id: number;
  name: string;
  short_code?: string | null;
  country_id?: number;
}

interface SmFixture {
  id: number;
  name?: string;
  starting_at: string;
  league_id: number;
  season_id?: number;
  participants?: (SmTeam & { meta?: { location?: "home" | "away" } })[];
  scores?: { score?: { participant?: string; goals?: number | null }; description?: string }[];
  league?: { id: number; name: string };
  state?: { state?: string; name?: string };
  venue?: { name?: string | null };
}

function coverage(hasLineups: boolean, hasOdds: boolean): CompetitionCoverage {
  return {
    fixtures: true,
    historicalResults: true,
    teamStatistics: false,
    expectedGoals: false,
    lineups: hasLineups,
    injuries: false,
    odds: hasOdds,
    corners: false,
    cards: false,
    level: hasOdds ? "B" : "C",
  };
}

function mapState(state: string | undefined): Fixture["status"] {
  const value = (state ?? "").toLowerCase();
  if (value === "finished" || value === "after_extra_time" || value === "after_penalties") return "finished";
  if (value === "inplay" || value === "live" || value === "ht" || value === "break") return "live";
  if (value === "postponed" || value === "cancelled" || value === "abandoned" || value === "awarded") return "postponed";
  return "scheduled";
}

function goalsFrom(entry: SmFixture, side: "home" | "away"): number | null {
  const current = (entry.scores ?? []).filter((score) => score.description === "CURRENT");
  const row = current.find((score) => score.score?.participant === side);
  const goals = row?.score?.goals;
  return typeof goals === "number" ? goals : null;
}

function mapFixture(entry: SmFixture): Fixture {
  const home = entry.participants?.find((team) => team.meta?.location === "home");
  const away = entry.participants?.find((team) => team.meta?.location === "away");
  if (!home || !away) {
    throw new ProviderFailure({
      providerId: PROVIDER_ID,
      operation: "getFixtures",
      kind: "invalid_response",
      detail: `fixture ${entry.id} is missing home/away participants; include participants`,
    });
  }
  return {
    id: `sm-fixture:${entry.id}`,
    competitionId: `sm:${entry.league_id}:${entry.season_id ?? 0}`,
    seasonId: String(entry.season_id ?? 0),
    homeTeamId: `sm-team:${home.id}`,
    awayTeamId: `sm-team:${away.id}`,
    kickoffAt: new Date(entry.starting_at).toISOString(),
    status: mapState(entry.state?.state),
    homeScore: goalsFrom(entry, "home"),
    awayScore: goalsFrom(entry, "away"),
    venue: entry.venue?.name ?? null,
    externalIds: { sportmonks: String(entry.id) },
  };
}

function mapResults(entries: SmFixture[]): HistoricalMatch[] {
  const rows: HistoricalMatch[] = [];
  for (const entry of entries) {
    if (mapState(entry.state?.state) !== "finished") continue;
    const home = goalsFrom(entry, "home");
    const away = goalsFrom(entry, "away");
    if (home === null || away === null) continue;
    const mapped = mapFixture(entry);
    rows.push({
      id: mapped.id,
      competitionId: mapped.competitionId,
      seasonId: mapped.seasonId,
      homeTeamId: mapped.homeTeamId,
      awayTeamId: mapped.awayTeamId,
      kickoffAt: mapped.kickoffAt,
      homeGoals: home,
      awayGoals: away,
    });
  }
  return rows;
}

interface SmOddsRow {
  fixture_id: number;
  bookmaker?: { name?: string } | null;
  bookmaker_name?: string;
  market_description?: string;
  label?: string;
  values?: { value?: string | number; handicap?: string | number | null; odds?: string | number }[];
}

export function createSportmonksProvider(apiTokens: readonly string[]): FootballProvider {
  const meta = PROVIDER_CATALOG.sportmonks;

  async function getEnvelope<T>(operation: string, path: string): Promise<SmEnvelope<T>> {
    const separator = path.includes("?") ? "&" : "?";
    const response = await providerFetch({
      providerId: PROVIDER_ID,
      operation,
      url: `${BASE_URL}${path}${separator}api_token=${encodeURIComponent(currentKey(PROVIDER_ID, apiTokens))}`,
    });
    const envelope = response.body as SmEnvelope<T>;
    if (envelope.data === undefined) {
      throw new ProviderFailure({
        providerId: PROVIDER_ID,
        operation,
        kind: "invalid_response",
        detail: "response did not contain a data field",
      });
    }
    return envelope;
  }

  async function get<T>(operation: string, path: string): Promise<T> {
    return (await getEnvelope<T>(operation, path)).data as T;
  }

  async function getAll<T>(
    operation: string,
    path: string,
    perPage = 25,
  ): Promise<{ data: T[]; requestsUsed: number }> {
    const data: T[] = [];
    let page = 1;
    let hasMore = true;
    while (hasMore) {
      const separator = path.includes("?") ? "&" : "?";
      const envelope = await getEnvelope<T[]>(operation, `${path}${separator}per_page=${perPage}&page=${page}`);
      if (!Array.isArray(envelope.data)) {
        throw new ProviderFailure({
          providerId: PROVIDER_ID,
          operation,
          kind: "invalid_response",
          detail: "response data was not an array",
        });
      }
      data.push(...envelope.data);
      hasMore = envelope.meta?.pagination?.has_more === true;
      page += 1;
    }
    return { data, requestsUsed: page - 1 };
  }

  function dateRanges(from: Date, to: Date): [string, string][] {
    const start = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
    const end = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
    const ranges: [string, string][] = [];
    for (let cursor = start; cursor <= end;) {
      const rangeEnd = Math.min(cursor + (MAX_DATE_RANGE_DAYS - 1) * DAY_MS, end);
      ranges.push([new Date(cursor).toISOString().slice(0, 10), new Date(rangeEnd).toISOString().slice(0, 10)]);
      cursor = rangeEnd + DAY_MS;
    }
    return ranges;
  }

  async function getFixturesInRange(operation: string, from: Date, to: Date): Promise<{
    data: SmFixture[];
    requestsUsed: number;
  }> {
    const data: SmFixture[] = [];
    let requestsUsed = 0;
    for (const [fromDate, toDate] of dateRanges(from, to)) {
      const result = await getAll<SmFixture>(
        operation,
        `/fixtures/between/${fromDate}/${toDate}?include=${FIXTURE_INCLUDE}`,
      );
      data.push(...result.data);
      requestsUsed += result.requestsUsed;
    }
    return { data, requestsUsed };
  }

  return {
    id: meta.id,
    displayName: meta.name,
    async getCompetitions(): Promise<ProviderResult<Competition[]>> {
      const result = await getAll<SmLeague>("getCompetitions", "/leagues?include=country;currentSeason", 50);
      return {
        data: result.data.map((league) => ({
          id: `sm:${league.id}:${league.current_season?.id ?? 0}`,
          name: league.name,
          country: league.country?.name ?? "Unknown",
          countryCode: league.country?.code ?? "",
          seasonId: String(league.current_season?.id ?? 0),
          seasonName: league.current_season?.name ?? String(league.current_season?.id ?? ""),
          coverage: coverage(false, false),
        })),
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: result.requestsUsed,
      };
    },

    async getTeams(competitionId: string): Promise<ProviderResult<Team[]>> {
      const competition = competitionId.match(/^sm:\d+:(\d+)$/);
      const seasonId = Number.parseInt(competition?.[1] ?? "", 10);
      if (!Number.isSafeInteger(seasonId) || seasonId <= 0) {
        throw new ProviderFailure({
          providerId: PROVIDER_ID,
          operation: "getTeams",
          kind: "invalid_request",
          detail: `competitionId ${competitionId} is not an sm:<leagueId>:<seasonId> reference`,
        });
      }
      const result = await getAll<SmTeam>("getTeams", `/teams/seasons/${seasonId}`, 50);
      return {
        data: result.data.map((team) => ({
          id: `sm-team:${team.id}`,
          name: team.name,
          shortName: team.short_code ?? team.name,
          country: "",
        })),
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: result.requestsUsed,
      };
    },

    async getFixtures(from: Date, to: Date): Promise<ProviderResult<Fixture[]>> {
      const result = await getFixturesInRange("getFixtures", from, to);
      return {
        data: result.data.map(mapFixture),
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: result.requestsUsed,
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
      const fixture = await get<SmFixture>(
        "getFixture",
        `/fixtures/${encodeURIComponent(id)}?include=participants;league;state;scores`,
      );
      return {
        data: fixture ? mapFixture(fixture) : null,
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: 1,
      };
    },

    async getTeamStatistics(): Promise<ProviderResult<TeamStatisticsSnapshot | null>> {
      // Sportmonks exposes per-season team statistics on a paid plan; rather than derive them
      // from a partial feed, report the capability as unsupported so the chain uses a provider
      // that does supply it.
      throw new ProviderFailure({
        providerId: PROVIDER_ID,
        operation: "getTeamStatistics",
        kind: "unsupported",
        detail: "team statistics are not mapped for this provider",
      });
    },

    async getResults(from: Date, to: Date): Promise<ProviderResult<HistoricalMatch[]>> {
      const result = await getFixturesInRange("getResults", from, to);
      return {
        data: mapResults(result.data),
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: result.requestsUsed,
      };
    },

    async getLineups(fixtureId: string): Promise<ProviderResult<unknown[]>> {
      const id = fixtureId.includes(":") ? fixtureId.split(":").pop() : fixtureId;
      const lineups = await get<unknown[]>(
        "getLineups",
        `/fixtures/${encodeURIComponent(id ?? "")}?include=lineups`,
      );
      return {
        data: Array.isArray(lineups) ? lineups : [],
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: 1,
      };
    },
  };
}

export function mapSportmonksMarket(description: string): MarketKey | null {
  const text = description.toLowerCase();
  if (text.includes("fulltime result") || text.includes("1x2") || text.includes("match winner")) return "1x2";
  if (text.includes("double chance")) return "double_chance";
  if (text.includes("both teams to score") || text.includes("btts")) return "btts";
  if (text.includes("total") || text.includes("over/under")) return "over_under";
  if (text.includes("asian handicap")) return "asian_handicap";
  return null;
}

export function createSportmonksOddsProvider(apiTokens: readonly string[]): OddsProvider {
  const meta = PROVIDER_CATALOG["sportmonks-odds"];

  async function fetchOdds(ref: FixtureReference): Promise<OddsSnapshot[]> {
    if (!ref.sportmonksId) {
      throw new ProviderFailure({
        providerId: ODDS_PROVIDER_ID,
        operation: "getOdds",
        kind: "unsupported",
        detail: "fixture reference has no sportmonksId (resolve provider ids during ingestion)",
      });
    }
    const response = await providerFetch({
      providerId: ODDS_PROVIDER_ID,
      operation: "getOdds",
      url: `${BASE_URL}/odds/pre-match/fixtures/${encodeURIComponent(ref.sportmonksId)}?include=bookmaker;market&api_token=${encodeURIComponent(currentKey(ODDS_PROVIDER_ID, apiTokens))}`,
    });
    const envelope = response.body as SmEnvelope<SmOddsRow[]>;
    const rows = Array.isArray(envelope.data) ? envelope.data : [];
    const capturedAt = new Date().toISOString();
    const snapshots: OddsSnapshot[] = [];

    for (const row of rows) {
      const market = mapSportmonksMarket(row.market_description ?? "");
      if (!market) continue;
      const bookmaker = row.bookmaker?.name ?? row.bookmaker_name ?? "Sportmonks";
      for (const value of row.values ?? []) {
        const label = String(value.value ?? row.label ?? "").trim().toLowerCase();
        const price = Number(value.odds);
        if (!Number.isFinite(price) || price <= 1) continue;
        const line = value.handicap === null || value.handicap === undefined ? null : Number(value.handicap);
        let selection: string | null = null;
        if (market === "1x2" || market === "double_chance") {
          if (label === "home" || label === "1") selection = market === "1x2" ? "home" : "home_or_draw";
          else if (label === "draw" || label === "x") selection = market === "1x2" ? "draw" : "draw_or_away";
          else if (label === "away" || label === "2") selection = market === "1x2" ? "away" : "home_or_away";
        } else if (market === "btts") {
          if (label === "yes") selection = "yes";
          else if (label === "no") selection = "no";
        } else if (market === "over_under") {
          if (label.startsWith("over")) selection = "over";
          else if (label.startsWith("under")) selection = "under";
        } else if (market === "asian_handicap" && Number.isFinite(line)) {
          selection = `handicap_${label}_${line}`;
        }
        if (!selection) continue;
        snapshots.push({
          id: `${ODDS_PROVIDER_ID}:${row.fixture_id}:${bookmaker}:${market}:${selection}:${line ?? "na"}`,
          fixtureId: ref.fixtureId,
          bookmaker,
          market,
          selection,
          line: Number.isFinite(line) ? line : null,
          oddsDecimal: price,
          capturedAt,
          source: ODDS_PROVIDER_ID,
          isVerified: false,
          isSuspended: false,
        });
      }
    }
    return snapshots;
  }

  return {
    id: meta.id,
    displayName: meta.name,
    async getOdds(ref: FixtureReference): Promise<ProviderResult<OddsSnapshot[]>> {
      return { data: await fetchOdds(ref), source: ODDS_PROVIDER_ID, fetchedAt: new Date().toISOString(), requestsUsed: 1 };
    },
    async getMarketOdds(ref: FixtureReference, market: MarketKey): Promise<ProviderResult<OddsSnapshot[]>> {
      const data = (await fetchOdds(ref)).filter((snapshot) => snapshot.market === market);
      return { data, source: ODDS_PROVIDER_ID, fetchedAt: new Date().toISOString(), requestsUsed: 1 };
    },
  };
}
