import type { Competition, Fixture, HistoricalMatch, OddsSnapshot, Season, Team } from "@/lib/domain/types";
import { z } from "zod";
import { getFootballProviderById, getProviders, getProviderStatus } from "@/lib/providers";
import type { FixtureReference } from "@/lib/providers/types";
import { mapCompetitionsToFixtureSeasons } from "./competition-mapping";
import { getAdminSupabase, type Json } from "./supabase";
import type { FootballDataset } from "./dataset";

const SNAPSHOT_ID = "current";
const FIXTURE_LOOKAHEAD_DAYS = 14;
const HISTORY_DAYS = 365;
const ODDS_FIXTURE_LIMIT = 12;
const TEAM_COMPETITION_LIMIT = 20;

type SnapshotPayload = Omit<FootballDataset, "oddsByFixture">;

const coverageSchema = z.object({
  fixtures: z.boolean(),
  historicalResults: z.boolean(),
  teamStatistics: z.boolean(),
  expectedGoals: z.boolean(),
  lineups: z.boolean(),
  injuries: z.boolean(),
  odds: z.boolean(),
  corners: z.boolean(),
  cards: z.boolean(),
  level: z.enum(["A", "B", "C"]),
});

const snapshotPayloadSchema = z.object({
  generatedAt: z.string(),
  competitions: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      country: z.string(),
      countryCode: z.string(),
      seasonId: z.string(),
      seasonName: z.string(),
      coverage: coverageSchema,
    }),
  ),
  seasons: z.array(
    z.object({
      id: z.string(),
      competitionId: z.string(),
      name: z.string(),
      startDate: z.string(),
      endDate: z.string(),
      isCurrent: z.boolean(),
    }),
  ),
  teams: z.array(z.object({ id: z.string(), name: z.string(), shortName: z.string(), country: z.string() })),
  fixtures: z.array(
    z.object({
      id: z.string(),
      competitionId: z.string(),
      seasonId: z.string(),
      homeTeamId: z.string(),
      awayTeamId: z.string(),
      kickoffAt: z.string(),
      status: z.enum(["scheduled", "live", "finished", "postponed"]),
      homeScore: z.number().nullable(),
      awayScore: z.number().nullable(),
      venue: z.string().nullable(),
      externalIds: z.record(z.string(), z.string()),
    }),
  ),
  history: z.array(
    z.object({
      id: z.string(),
      competitionId: z.string(),
      seasonId: z.string(),
      homeTeamId: z.string(),
      awayTeamId: z.string(),
      kickoffAt: z.string(),
      homeGoals: z.number(),
      awayGoals: z.number(),
    }),
  ),
  odds: z.array(
    z.object({
      id: z.string(),
      fixtureId: z.string(),
      bookmaker: z.string(),
      market: z.enum(["1x2", "double_chance", "over_under", "btts", "correct_score", "team_totals", "asian_handicap", "european_handicap"]),
      selection: z.string(),
      line: z.number().nullable(),
      oddsDecimal: z.number(),
      capturedAt: z.string(),
      source: z.string(),
      isVerified: z.boolean(),
      isSuspended: z.boolean(),
    }),
  ),
  bookmakers: z.array(z.string()),
});

const ingestionReportSchema = z.object({
  updatedAt: z.string(),
  footballSource: z.string(),
  oddsSource: z.string().nullable(),
  fixturesFetched: z.number(),
  resultsFetched: z.number(),
  oddsFetched: z.number(),
  warnings: z.array(z.string()),
});

interface IngestionReport {
  updatedAt: string;
  footballSource: string;
  oddsSource: string | null;
  fixturesFetched: number;
  resultsFetched: number;
  oddsFetched: number;
  warnings: string[];
}

function snapshotPayload(dataset: FootballDataset): SnapshotPayload {
  const { oddsByFixture: _oddsByFixture, ...payload } = dataset;
  return payload;
}

function datasetFromPayload(payload: SnapshotPayload): FootballDataset {
  const oddsByFixture = new Map<string, OddsSnapshot[]>();
  for (const snapshot of payload.odds) {
    const rows = oddsByFixture.get(snapshot.fixtureId) ?? [];
    rows.push(snapshot);
    oddsByFixture.set(snapshot.fixtureId, rows);
  }
  return { ...payload, oddsByFixture };
}

function toJson(value: unknown): Json {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) throw new Error("Could not serialize the live dataset snapshot.");
  return JSON.parse(serialized) as Json;
}

function fixtureReference(fixture: Fixture): FixtureReference {
  return {
    fixtureId: fixture.id,
    apiFootballId: fixture.externalIds["api-football"],
    sportmonksId: fixture.externalIds.sportmonks,
    footballDataId: fixture.externalIds["football-data"],
  };
}

function combineById<T extends { id: string }>(older: T[], newer: T[]): T[] {
  const byId = new Map(older.map((row) => [row.id, row]));
  for (const row of newer) byId.set(row.id, row);
  return [...byId.values()];
}

function mergeDataset(
  previous: FootballDataset | null,
  current: Omit<FootballDataset, "oddsByFixture">,
  now: Date,
): FootballDataset {
  const cutoff = now.getTime() - 2 * 365 * 86_400_000;
  const fixtures = combineById(previous?.fixtures ?? [], current.fixtures).filter(
    (fixture) => new Date(fixture.kickoffAt).getTime() >= cutoff,
  );
  const history = combineById(previous?.history ?? [], current.history).filter(
    (match) => new Date(match.kickoffAt).getTime() >= cutoff,
  );
  const odds = combineById(previous?.odds ?? [], current.odds).filter(
    (snapshot) => new Date(snapshot.capturedAt).getTime() >= now.getTime() - 30 * 86_400_000,
  );
  const oddsByFixture = new Map<string, OddsSnapshot[]>();
  for (const snapshot of odds) {
    const rows = oddsByFixture.get(snapshot.fixtureId) ?? [];
    rows.push(snapshot);
    oddsByFixture.set(snapshot.fixtureId, rows);
  }

  return {
    generatedAt: current.generatedAt,
    competitions: combineById(previous?.competitions ?? [], current.competitions),
    seasons: combineById(previous?.seasons ?? [], current.seasons),
    teams: combineById(previous?.teams ?? [], current.teams),
    fixtures,
    history,
    odds,
    oddsByFixture,
    bookmakers: [...new Set(odds.map((snapshot) => snapshot.bookmaker))],
  };
}

async function readPreviousDataset(): Promise<FootballDataset | null> {
  const { data, error } = await getAdminSupabase()
    .from("live_dataset_snapshots")
    .select("payload")
    .eq("id", SNAPSHOT_ID)
    .maybeSingle();
  if (error) throw new Error(`Could not read the previous live dataset: ${error.message}`);
  if (!data) return null;

  const payload = snapshotPayloadSchema.parse(data.payload);
  return datasetFromPayload(payload);
}

async function saveDataset(dataset: FootballDataset, report: IngestionReport): Promise<void> {
  const { error } = await getAdminSupabase().from("live_dataset_snapshots").upsert(
    {
      id: SNAPSHOT_ID,
      payload: toJson(snapshotPayload(dataset)),
      provider_status: toJson(report),
      updated_at: report.updatedAt,
    },
    { onConflict: "id" },
  );
  if (error) throw new Error(`Could not save the live dataset snapshot: ${error.message}`);
}

export async function runLiveIngestion(): Promise<IngestionReport> {
  const providers = getProviders();
  const status = getProviderStatus();
  if (!status.configured.football.length) throw new Error("No football provider credentials are configured.");

  const now = new Date();
  const from = new Date(now.getTime() - HISTORY_DAYS * 86_400_000);
  const to = new Date(now.getTime() + FIXTURE_LOOKAHEAD_DAYS * 86_400_000);
  const warnings: string[] = [];

  const fixtureResult = await providers.football.getFixtures(now, to);
  const footballProvider = getFootballProviderById(fixtureResult.source);
  const competitionResult = await footballProvider.getCompetitions();
  let historyResult: Awaited<ReturnType<typeof providers.football.getResults>> | null = null;
  try {
    historyResult = await footballProvider.getResults(from, now);
  } catch (error) {
    warnings.push(`Historical results were not refreshed: ${error instanceof Error ? error.message : "unknown provider error"}`);
  }

  const competitionsById =
    competitionResult.source === fixtureResult.source
      ? mapCompetitionsToFixtureSeasons(competitionResult.data, [
          ...fixtureResult.data.map(({ competitionId, seasonId }) => ({ competitionId, seasonId })),
          ...(historyResult?.source === fixtureResult.source
            ? historyResult.data.map(({ competitionId, seasonId }) => ({ competitionId, seasonId }))
            : []),
        ])
      : new Map();
  if (competitionResult.source !== fixtureResult.source) {
    warnings.push(
      `Competition metadata came from ${competitionResult.source}, but fixtures came from ${fixtureResult.source}; mismatched IDs were excluded.`,
    );
  }
  const relevantCompetitionIds = [...new Set(fixtureResult.data.map((fixture) => fixture.competitionId))].slice(
    0,
    TEAM_COMPETITION_LIMIT,
  );
  const teams: Team[] = [];
  for (const competitionId of relevantCompetitionIds) {
    try {
      const result = await footballProvider.getTeams(competitionId);
      if (result.source !== fixtureResult.source) {
        warnings.push(`Skipped team mapping for ${competitionId}: it came from a different provider than the fixtures.`);
        continue;
      }
      teams.push(...result.data);
    } catch (error) {
      warnings.push(
        `Could not load teams for ${competitionId}: ${error instanceof Error ? error.message : "unknown provider error"}`,
      );
    }
  }
  if (fixtureResult.data.length > 0 && relevantCompetitionIds.length < new Set(fixtureResult.data.map((row) => row.competitionId)).size) {
    warnings.push(`Team lookups were limited to ${TEAM_COMPETITION_LIMIT} competitions to protect provider quotas.`);
  }

  const teamsById = new Map(teams.map((team) => [team.id, team]));
  const fixtures = fixtureResult.data.filter((fixture) => {
    const missing: string[] = [];
    if (!competitionsById.has(fixture.competitionId)) missing.push(`competition ${fixture.competitionId}`);
    if (!teamsById.has(fixture.homeTeamId)) missing.push(`team ${fixture.homeTeamId}`);
    if (!teamsById.has(fixture.awayTeamId)) missing.push(`team ${fixture.awayTeamId}`);
    if (missing.length > 0) {
      warnings.push(`Skipped fixture ${fixture.id}: metadata missing for ${missing.join(", ")}.`);
      return false;
    }
    return true;
  });
  const relevantCompetitions = [...new Set(fixtures.map((fixture) => fixture.competitionId))]
    .map((id) => competitionsById.get(id))
    .filter((competition): competition is Competition => Boolean(competition));
  const relevantSeasons: Season[] = relevantCompetitions.map((competition) => ({
    id: competition.seasonId,
    competitionId: competition.id,
    name: competition.seasonName,
    startDate: "",
    endDate: "",
    isCurrent: true,
  }));
  const relevantHistory =
    historyResult?.source === fixtureResult.source
      ? historyResult.data.filter((match) => competitionsById.has(match.competitionId))
      : [];
  if (historyResult && historyResult.source !== fixtureResult.source) {
    warnings.push("Historical results came from a different provider; they were excluded to prevent mismatched team IDs.");
  }

  const odds: OddsSnapshot[] = [];
  let oddsSource: string | null = null;
  if (status.configured.odds.length === 0) {
    warnings.push("No odds provider credentials are configured; live fixtures will have no bookmaker prices.");
  } else {
    const upcoming = fixtures
      .filter((fixture) => fixture.status === "scheduled")
      .sort((left, right) => Date.parse(left.kickoffAt) - Date.parse(right.kickoffAt))
      .slice(0, ODDS_FIXTURE_LIMIT);
    for (const fixture of upcoming) {
      try {
        const result = await providers.odds.getOdds(fixtureReference(fixture));
        oddsSource = result.source;
        odds.push(...result.data);
      } catch (error) {
        warnings.push(`Odds unavailable for fixture ${fixture.id}: ${error instanceof Error ? error.message : "provider error"}`);
      }
    }
    if (upcoming.length < fixtures.filter((fixture) => fixture.status === "scheduled").length) {
      warnings.push(`Odds refresh was limited to the next ${ODDS_FIXTURE_LIMIT} scheduled fixtures to protect provider quotas.`);
    }
  }

  const current: Omit<FootballDataset, "oddsByFixture"> = {
    generatedAt: now.toISOString(),
    competitions: relevantCompetitions,
    seasons: relevantSeasons,
    teams,
    fixtures,
    history: relevantHistory,
    odds,
    bookmakers: [...new Set(odds.map((snapshot) => snapshot.bookmaker))],
  };
  const dataset = mergeDataset(await readPreviousDataset(), current, now);
  const report: IngestionReport = {
    updatedAt: now.toISOString(),
    footballSource: fixtureResult.source,
    oddsSource,
    fixturesFetched: fixtures.length,
    resultsFetched: relevantHistory.length,
    oddsFetched: odds.length,
    warnings,
  };
  await saveDataset(dataset, report);
  return report;
}

export interface LiveDatasetSnapshot {
  dataset: FootballDataset;
  updatedAt: string | null;
  report: IngestionReport | null;
}

export async function readLiveDataset(): Promise<LiveDatasetSnapshot> {
  const { data, error } = await getAdminSupabase()
    .from("live_dataset_snapshots")
    .select("payload, provider_status, updated_at")
    .eq("id", SNAPSHOT_ID)
    .maybeSingle();
  if (error) throw new Error(`Could not read the live dataset: ${error.message}`);
  if (!data) {
    return {
      dataset: {
        generatedAt: new Date().toISOString(),
        competitions: [],
        seasons: [],
        teams: [],
        fixtures: [],
        history: [],
        odds: [],
        oddsByFixture: new Map(),
        bookmakers: [],
      },
      updatedAt: null,
      report: null,
    };
  }

  const payload = snapshotPayloadSchema.parse(data.payload);
  return {
    dataset: datasetFromPayload(payload),
    updatedAt: data.updated_at,
    report: ingestionReportSchema.parse(data.provider_status),
  };
}

export type { IngestionReport };
