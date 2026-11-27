/**
 * Demo provider adapter. It exposes the simulated dataset through the same interfaces a live
 * provider implements, so the chain can fall back to it without the rest of the app noticing.
 */

import type {
  Competition,
  Fixture,
  HistoricalMatch,
  OddsSnapshot,
  Team,
  TeamStatisticsSnapshot,
} from "@/lib/domain/types";
import { getDemoDataset } from "@/lib/data/dataset";
import type { FootballProvider, FixtureReference, OddsProvider, ProviderResult } from "./types";

function wrap<T>(data: T, source: string): ProviderResult<T> {
  return { data, source, fetchedAt: new Date().toISOString(), requestsUsed: 1 };
}

export const demoFootballProvider: FootballProvider = {
  id: "demo",
  displayName: "Simulated feed",
  async getCompetitions() {
    return wrap(getDemoDataset().competitions, "demo_feed");
  },
  async getTeams(competitionId: string) {
    const dataset = getDemoDataset();
    const teamIds = new Set(
      dataset.fixtures
        .filter((fixture) => fixture.competitionId === competitionId)
        .flatMap((fixture) => [fixture.homeTeamId, fixture.awayTeamId]),
    );
    return wrap(
      dataset.teams.filter((team) => teamIds.has(team.id)),
      "demo_feed",
    );
  },
  async getFixtures(from: Date, to: Date) {
    const dataset = getDemoDataset();
    const fixtures = dataset.fixtures.filter((fixture) => {
      const kickoff = new Date(fixture.kickoffAt).getTime();
      return kickoff >= from.getTime() && kickoff <= to.getTime();
    });
    return wrap(fixtures, "demo_feed");
  },
  async getFixture(externalId: string) {
    const fixture = getDemoDataset().fixtures.find((candidate) => candidate.id === externalId) ?? null;
    return wrap(fixture, "demo_feed");
  },
  async getTeamStatistics(teamId: string) {
    const dataset = getDemoDataset();
    const matches = dataset.history.filter(
      (match) => match.homeTeamId === teamId || match.awayTeamId === teamId,
    );
    if (matches.length === 0) return wrap<TeamStatisticsSnapshot | null>(null, "demo_feed");
    let goalsFor = 0;
    let goalsAgainst = 0;
    for (const match of matches) {
      const isHome = match.homeTeamId === teamId;
      goalsFor += isHome ? match.homeGoals : match.awayGoals;
      goalsAgainst += isHome ? match.awayGoals : match.homeGoals;
    }
    const snapshot: TeamStatisticsSnapshot = {
      teamId,
      matchesPlayed: matches.length,
      goalsFor,
      goalsAgainst,
      goalsForPerGame: goalsFor / matches.length,
      goalsAgainstPerGame: goalsAgainst / matches.length,
      source: "demo_feed",
      asOf: dataset.generatedAt,
    };
    return wrap(snapshot, "demo_feed");
  },
  async getResults(from: Date, to: Date) {
    const history = getDemoDataset().history.filter((match) => {
      const kickoff = new Date(match.kickoffAt).getTime();
      return kickoff >= from.getTime() && kickoff <= to.getTime();
    });
    return wrap(history, "demo_feed");
  },
  async getLineups() {
    return wrap<unknown[]>([], "demo_feed");
  },
};

export const demoOddsProvider: OddsProvider = {
  id: "demo",
  displayName: "Simulated prices",
  async getOdds(ref: FixtureReference) {
    return wrap(getDemoDataset().oddsByFixture.get(ref.fixtureId) ?? [], "demo_feed");
  },
  async getMarketOdds(ref: FixtureReference, market: string) {
    const odds = (getDemoDataset().oddsByFixture.get(ref.fixtureId) ?? []).filter(
      (snapshot: OddsSnapshot) => snapshot.market === market,
    );
    return wrap(odds, "demo_feed");
  },
};

export type { Competition, Fixture, HistoricalMatch, OddsSnapshot, Team };
