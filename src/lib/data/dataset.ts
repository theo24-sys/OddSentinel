/**
 * DEMO DATASET — SIMULATED DATA.
 *
 * The workspace has no football or odds provider credentials, so this module generates a
 * deterministic simulated competition structure, results and prices. It is fixture
 * shaped exactly like a provider feed (see src/lib/providers/types.ts) so replacing it
 * with API-Football / Sportmonks and The Odds API is an adapter change, not a rewrite.
 *
 * Every value produced here is synthetic. Nothing in it is a real result or a real price,
 * and the UI labels it as such.
 */

import type {
  Competition,
  Fixture,
  HistoricalMatch,
  OddsSnapshot,
  Season,
  Team,
} from "@/lib/domain/types";
import { buildScoreMatrix } from "@/lib/engine/poisson";
import { buildQuotes } from "@/lib/engine/predict";
import { createRng } from "./rng";

export interface DemoDataset {
  generatedAt: string;
  competitions: Competition[];
  seasons: Season[];
  teams: Team[];
  fixtures: Fixture[];
  history: HistoricalMatch[];
  odds: OddsSnapshot[];
  oddsByFixture: Map<string, OddsSnapshot[]>;
  bookmakers: string[];
}

interface LeagueSpec {
  id: string;
  name: string;
  country: string;
  countryCode: string;
  seasonName: string;
  teams: string[];
  level: "A" | "B" | "C";
  hasOdds: boolean;
  hasPriorSeason: boolean;
  completedRounds: number;
  venuePrefix: string;
}

const LEAGUES: LeagueSpec[] = [
  {
    id: "comp-epl",
    name: "Premier League",
    country: "England",
    countryCode: "GB",
    seasonName: "2026/27",
    level: "A",
    hasOdds: true,
    hasPriorSeason: true,
    completedRounds: 16,
    venuePrefix: "Stadium of",
    teams: [
      "Arsenal",
      "Aston Villa",
      "Bournemouth",
      "Brentford",
      "Brighton",
      "Chelsea",
      "Crystal Palace",
      "Everton",
      "Fulham",
      "Liverpool",
      "Manchester City",
      "Manchester United",
      "Newcastle United",
      "Nottingham Forest",
      "Sunderland",
      "Tottenham Hotspur",
      "West Ham United",
      "Wolverhampton Wanderers",
      "Leeds United",
      "Burnley",
    ],
  },
  {
    id: "comp-laliga",
    name: "La Liga",
    country: "Spain",
    countryCode: "ES",
    seasonName: "2026/27",
    level: "A",
    hasOdds: true,
    hasPriorSeason: true,
    completedRounds: 16,
    venuePrefix: "Estadio",
    teams: [
      "Real Madrid",
      "Barcelona",
      "Atletico Madrid",
      "Athletic Club",
      "Real Sociedad",
      "Villarreal",
      "Real Betis",
      "Sevilla",
      "Valencia",
      "Girona",
      "Celta Vigo",
      "Rayo Vallecano",
      "Osasuna",
      "Getafe",
      "Mallorca",
      "Alaves",
      "Espanyol",
      "Elche",
      "Levante",
      "Real Oviedo",
    ],
  },
  {
    id: "comp-kpl",
    name: "Kenyan Premier League",
    country: "Kenya",
    countryCode: "KE",
    seasonName: "2026/27",
    level: "C",
    hasOdds: false,
    hasPriorSeason: false,
    completedRounds: 11,
    venuePrefix: "Ground",
    teams: [
      "Gor Mahia",
      "Tusker",
      "Bandari",
      "AFC Leopards",
      "Sofapaka",
      "Ulinzi Stars",
      "Kakamega Homeboyz",
      "KCB",
      "Kariobangi Sharks",
      "Nzoia Sugar",
      "Posta Rangers",
      "Mathare United",
      "Wazito",
      "Nairobi City Stars",
      "Bidco United",
      "Talanta",
      "Muranga Seal",
      "Shabana",
    ],
  },
];

// Sharp demo prices: a realistic margin with modest noise, so the value detector is not fed
// manufactured edges. A noisy feed would flag half the card as value, which is a lie about
// how often an edge exists.
const BOOKMAKERS = [
  { name: "DemoBook Alpha", source: "demo_feed_alpha", margin: 1.04 },
  { name: "DemoBook Beta", source: "demo_feed_beta", margin: 1.052 },
] as const;

const BASE_GOAL_RATE = Math.log(1.32);
const HOME_ADVANTAGE = Math.log(1.22);

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function shortName(name: string): string {
  const words = name.split(" ");
  if (words.length === 1) return name.slice(0, 4).toUpperCase();
  return words.map((word) => word[0]).join("").toUpperCase().slice(0, 4);
}

function roundRobin(teamIds: string[]): [string, string][][] {
  const teams = teamIds.slice();
  if (teams.length % 2 === 1) teams.push("__BYE__");
  const size = teams.length;
  const rounds: [string, string][][] = [];

  for (let round = 0; round < size - 1; round += 1) {
    const pairs: [string, string][] = [];
    for (let index = 0; index < size / 2; index += 1) {
      const home = teams[index];
      const away = teams[size - 1 - index];
      if (home === "__BYE__" || away === "__BYE__") continue;
      pairs.push(round % 2 === 0 ? [home, away] : [away, home]);
    }
    rounds.push(pairs);
    const last = teams.pop();
    if (last) teams.splice(1, 0, last);
  }

  const reversed = rounds.map((pairs) => pairs.map(([home, away]) => [away, home] as [string, string]));
  return [...rounds, ...reversed];
}

function kickoffAt(base: Date, weekOffset: number, slot: number): Date {
  const date = new Date(base.getTime() + weekOffset * 7 * 86_400_000 + slot * 3 * 3_600_000);
  date.setUTCHours(14 + (slot % 4) * 2, slot % 2 === 0 ? 0 : 30, 0, 0);
  return date;
}

function priceFrom(probability: number, margin: number, noise: number): number {
  const safeProbability = Math.min(Math.max(probability, 0.005), 0.985);
  const price = 1 / (safeProbability * margin * Math.exp(noise));
  return Math.round(Math.min(Math.max(price, 1.02), 60) * 100) / 100;
}

interface LeagueContext {
  competition: Competition;
  teams: Team[];
  latent: Map<string, { attack: number; defence: number }>;
}

function buildLeague(spec: LeagueSpec, now: Date, context: { teams: Team[]; teamById: Map<string, Team> }): {
  competition: Competition;
  season: Season;
  context: LeagueContext;
  history: HistoricalMatch[];
  fixtures: Fixture[];
  odds: OddsSnapshot[];
} {
  const competition: Competition = {
    id: spec.id,
    name: spec.name,
    country: spec.country,
    countryCode: spec.countryCode,
    seasonId: `${spec.id}-s1`,
    seasonName: spec.seasonName,
    coverage: {
      fixtures: true,
      historicalResults: true,
      teamStatistics: spec.level === "A",
      expectedGoals: spec.level === "A",
      lineups: spec.level === "A",
      injuries: spec.level === "A",
      odds: spec.hasOdds,
      corners: spec.level === "A",
      cards: spec.level === "A",
      level: spec.level,
    },
  };

  const season: Season = {
    id: `${spec.id}-s1`,
    competitionId: spec.id,
    name: spec.seasonName,
    startDate: new Date(now.getTime() - 120 * 86_400_000).toISOString(),
    endDate: new Date(now.getTime() + 220 * 86_400_000).toISOString(),
    isCurrent: true,
  };

  const rng = createRng(`${spec.id}-generator`);
  const teams: Team[] = spec.teams.map((name) => ({
    id: `${slug(spec.id)}-${slug(name)}`,
    name,
    shortName: shortName(name),
    country: spec.country,
  }));
  context.teams.push(...teams);
  for (const team of teams) context.teamById.set(team.id, team);

  const latent = new Map<string, { attack: number; defence: number }>();
  for (const team of teams) {
    latent.set(team.id, {
      attack: Math.min(Math.max(rng.normal(0, 0.2), -0.42), 0.42),
      defence: Math.min(Math.max(rng.normal(0, 0.19), -0.4), 0.4),
    });
  }

  const leagueContext: LeagueContext = { competition, teams, latent };
  const history: HistoricalMatch[] = [];
  const fixtures: Fixture[] = [];
  const odds: OddsSnapshot[] = [];

  const schedule = roundRobin(teams.map((team) => team.id));
  const priorSeasonId = `${spec.id}-s0`;
  const currentStart = new Date(now.getTime() - 120 * 86_400_000);

  const simulate = (
    homeTeamId: string,
    awayTeamId: string,
    kickoff: Date,
    seasonId: string,
    record: "history" | "fixture",
  ) => {
    const home = latent.get(homeTeamId) ?? { attack: 0, defence: 0 };
    const away = latent.get(awayTeamId) ?? { attack: 0, defence: 0 };
    const lambdaHome = Math.min(
      Math.max(Math.exp(BASE_GOAL_RATE + HOME_ADVANTAGE + home.attack - away.defence), 0.15),
      4.5,
    );
    const lambdaAway = Math.min(Math.max(Math.exp(BASE_GOAL_RATE + away.attack - home.defence), 0.15), 4.5);
    const homeGoals = rng.poisson(lambdaHome);
    const awayGoals = rng.poisson(lambdaAway);
    const id = `${spec.id}-${record}-${kickoff.getTime()}-${homeTeamId}-${awayTeamId}`;

    if (record === "history") {
      history.push({
        id,
        competitionId: spec.id,
        seasonId,
        homeTeamId,
        awayTeamId,
        kickoffAt: kickoff.toISOString(),
        homeGoals,
        awayGoals,
      });
      return;
    }

    fixtures.push({
      id,
      competitionId: spec.id,
      seasonId,
      homeTeamId,
      awayTeamId,
      kickoffAt: kickoff.toISOString(),
      status: "scheduled",
      homeScore: null,
      awayScore: null,
      venue: null,
      externalIds: {},
    });
  };

  // Previous season (bulk history import equivalent).
  if (spec.hasPriorSeason) {
    schedule.forEach((pairs, week) => {
      pairs.forEach(([homeTeamId, awayTeamId], slot) => {
        const kickoff = kickoffAt(currentStart, week - schedule.length - 4, slot);
        if (kickoff.getTime() >= now.getTime()) return;
        simulate(homeTeamId, awayTeamId, kickoff, priorSeasonId, "history");
      });
    });
  }

  // Current season: completed rounds, then scheduled rounds.
  schedule.forEach((pairs, week) => {
    const kickoff = kickoffAt(currentStart, week, 0);
    pairs.forEach(([homeTeamId, awayTeamId], slot) => {
      const matchKickoff = new Date(kickoff.getTime() + slot * 2 * 3_600_000);
      if (week < spec.completedRounds) {
        if (matchKickoff.getTime() < now.getTime()) {
          simulate(homeTeamId, awayTeamId, matchKickoff, season.id, "history");
        }
        return;
      }
      if (week >= spec.completedRounds + 3) return;
      const upcoming = new Date(now.getTime() + (week - spec.completedRounds) * 7 * 86_400_000 + 2 * 86_400_000 + slot * 2 * 3_600_000);
      simulate(homeTeamId, awayTeamId, upcoming, season.id, "fixture");
    });
  });

  // Odds: full market set for scheduled fixtures, 1X2 closing prices for the evaluation window.
  if (spec.hasOdds) {
    const teamName = (teamId: string) => context.teamById.get(teamId)?.name ?? teamId;

    for (const fixture of fixtures) {
      const home = latent.get(fixture.homeTeamId) ?? { attack: 0, defence: 0 };
      const away = latent.get(fixture.awayTeamId) ?? { attack: 0, defence: 0 };
      const lambdaHome = Math.exp(BASE_GOAL_RATE + HOME_ADVANTAGE + home.attack - away.defence);
      const lambdaAway = Math.exp(BASE_GOAL_RATE + away.attack - home.defence);
      const trueMatrix = buildScoreMatrix(lambdaHome, lambdaAway, 0);
      const quotes = buildQuotes(trueMatrix, teamName(fixture.homeTeamId), teamName(fixture.awayTeamId));
      // Scheduled prices are captured shortly before the model runs, so freshness is measurable.
      const capturedAt = new Date(now.getTime() - 5 * 60_000).toISOString();

      for (const book of BOOKMAKERS) {
        for (const quote of quotes) {
          const noise = rng.normal(0, 0.022);
          odds.push({
            id: `${fixture.id}-${book.name}-${quote.market}-${quote.line ?? "na"}-${quote.selection}`,
            fixtureId: fixture.id,
            bookmaker: book.name,
            market: quote.market,
            selection: quote.selection,
            line: quote.line,
            oddsDecimal: priceFrom(quote.probability, book.margin, noise),
            capturedAt,
            source: book.source,
            isVerified: false,
            isSuspended: false,
          });
        }
      }
    }

    const evaluationMatches = history
      .filter((match) => match.seasonId === season.id)
      .slice()
      .sort((left, right) => new Date(left.kickoffAt).getTime() - new Date(right.kickoffAt).getTime());

    for (const match of evaluationMatches) {
      const home = latent.get(match.homeTeamId) ?? { attack: 0, defence: 0 };
      const away = latent.get(match.awayTeamId) ?? { attack: 0, defence: 0 };
      const lambdaHome = Math.exp(BASE_GOAL_RATE + HOME_ADVANTAGE + home.attack - away.defence);
      const lambdaAway = Math.exp(BASE_GOAL_RATE + away.attack - home.defence);
      const trueMatrix = buildScoreMatrix(lambdaHome, lambdaAway, 0);
      const names = { home: teamName(match.homeTeamId), away: teamName(match.awayTeamId) };
      const quotes = buildQuotes(trueMatrix, names.home, names.away).filter((quote) => quote.market === "1x2");
      const capturedAt = new Date(new Date(match.kickoffAt).getTime() - 60 * 60_000).toISOString();

      for (const quote of quotes) {
        odds.push({
          id: `${match.id}-hist-${quote.selection}`,
          fixtureId: match.id,
          bookmaker: BOOKMAKERS[0].name,
          market: "1x2",
          selection: quote.selection,
          line: null,
          oddsDecimal: priceFrom(quote.probability, BOOKMAKERS[0].margin, rng.normal(0, 0.02)),
          capturedAt,
          source: BOOKMAKERS[0].source,
          isVerified: false,
          isSuspended: false,
        });
      }
    }
  }

  fixtures.sort((left, right) => new Date(left.kickoffAt).getTime() - new Date(right.kickoffAt).getTime());

  return { competition, season, context: leagueContext, history, fixtures, odds };
}

let cached: DemoDataset | null = null;

export function getDemoDataset(): DemoDataset {
  if (cached) return cached;

  const now = new Date();

  // Round to the minute so repeated builds in one process agree on time.
  now.setSeconds(0, 0);

  const competitions: Competition[] = [];
  const seasons: Season[] = [];
  const teams: Team[] = [];
  const fixtures: Fixture[] = [];
  const history: HistoricalMatch[] = [];
  const odds: OddsSnapshot[] = [];
  const context = { teams, teamById: new Map<string, Team>() };

  for (const spec of LEAGUES) {
    const built = buildLeague(spec, now, context);
    competitions.push(built.competition);
    seasons.push(built.season);
    history.push(...built.history);
    fixtures.push(...built.fixtures);
    odds.push(...built.odds);
  }

  const oddsByFixture = new Map<string, OddsSnapshot[]>();
  for (const snapshot of odds) {
    const list = oddsByFixture.get(snapshot.fixtureId) ?? [];
    list.push(snapshot);
    oddsByFixture.set(snapshot.fixtureId, list);
  }

  cached = {
    generatedAt: now.toISOString(),
    competitions,
    seasons,
    teams,
    fixtures,
    history,
    odds,
    oddsByFixture,
    bookmakers: BOOKMAKERS.map((book) => book.name),
  };

  return cached;
}
