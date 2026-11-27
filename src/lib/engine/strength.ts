/**
 * Team strength estimation: time-decayed attack/defence parameters, Elo ratings and
 * recency-weighted form.
 *
 * The blueprint's recency weight w_i = e^(-lambda*d_i) is parameterised here by a
 * half-life in days: lambda = ln(2) / halfLifeDays.
 */

import type { FormEntry, FormSummary, HistoricalMatch } from "@/lib/domain/types";

export interface StrengthOptions {
  asOf: Date;
  halfLifeDays?: number;
  iterations?: number;
  priorMatches?: number;
}

export interface StrengthModel {
  /** baseline log goal rate per team per match (neutral venue, average attack/defence) */
  mu: number;
  homeAdvantage: number;
  attack: Record<string, number>;
  defence: Record<string, number>;
  /** raw (unweighted) match count per team */
  matchCount: Record<string, number>;
  /** effective sample size per team after time decay */
  effectiveSample: Record<string, number>;
  asOf: string;
  matchesUsed: number;
  halfLifeDays: number;
}

const DEFAULT_HALF_LIFE_DAYS = 180;
const DEFAULT_ITERATIONS = 60;
const DEFAULT_PRIOR_MATCHES = 4;

export function decayWeight(daysAgo: number, halfLifeDays: number): number {
  const safeHalfLife = Math.max(halfLifeDays, 1);
  return Math.pow(0.5, Math.max(0, daysAgo) / safeHalfLife);
}

export function daysBetween(from: Date, to: Date): number {
  return (to.getTime() - from.getTime()) / 86_400_000;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

interface WeightedRow {
  homeTeamId: string;
  awayTeamId: string;
  homeGoals: number;
  awayGoals: number;
  weight: number;
}

/**
 * Fit attack/defence parameters by weighted coordinate ascent on the Poisson likelihood.
 *
 *   lambda_home = exp(mu + homeAdvantage + attack_home - defence_away)
 *   lambda_away = exp(mu + attack_away - defence_home)
 *
 * Each coordinate update solves
 *   attack_t  = log(weighted goals for / weighted goals expected without attack_t)
 *   defence_t = log(weighted goals expected without defence_t / weighted goals against)
 * and attack/defence are centred at zero after each sweep, with mu absorbing the level.
 */
export function fitStrength(matches: HistoricalMatch[], options: StrengthOptions): StrengthModel {
  const asOf = options.asOf;
  const halfLifeDays = options.halfLifeDays ?? DEFAULT_HALF_LIFE_DAYS;
  const iterations = options.iterations ?? DEFAULT_ITERATIONS;
  const priorMatches = options.priorMatches ?? DEFAULT_PRIOR_MATCHES;

  const rows: WeightedRow[] = [];
  for (const match of matches) {
    const kickoff = new Date(match.kickoffAt);
    if (kickoff.getTime() >= asOf.getTime()) continue;
    rows.push({
      homeTeamId: match.homeTeamId,
      awayTeamId: match.awayTeamId,
      homeGoals: match.homeGoals,
      awayGoals: match.awayGoals,
      weight: decayWeight(daysBetween(kickoff, asOf), halfLifeDays),
    });
  }

  const goalsFor: Record<string, number> = {};
  const goalsAgainst: Record<string, number> = {};
  const weightSum: Record<string, number> = {};
  const rawCount: Record<string, number> = {};
  const asHome = new Map<string, WeightedRow[]>();
  const asAway = new Map<string, WeightedRow[]>();

  let totalHomeGoals = 0;
  let totalAwayGoals = 0;
  let totalWeight = 0;

  const push = (map: Map<string, WeightedRow[]>, key: string, row: WeightedRow) => {
    const list = map.get(key);
    if (list) list.push(row);
    else map.set(key, [row]);
  };

  for (const row of rows) {
    goalsFor[row.homeTeamId] = (goalsFor[row.homeTeamId] ?? 0) + row.weight * row.homeGoals;
    goalsAgainst[row.homeTeamId] = (goalsAgainst[row.homeTeamId] ?? 0) + row.weight * row.awayGoals;
    goalsFor[row.awayTeamId] = (goalsFor[row.awayTeamId] ?? 0) + row.weight * row.awayGoals;
    goalsAgainst[row.awayTeamId] = (goalsAgainst[row.awayTeamId] ?? 0) + row.weight * row.homeGoals;
    weightSum[row.homeTeamId] = (weightSum[row.homeTeamId] ?? 0) + row.weight;
    weightSum[row.awayTeamId] = (weightSum[row.awayTeamId] ?? 0) + row.weight;
    rawCount[row.homeTeamId] = (rawCount[row.homeTeamId] ?? 0) + 1;
    rawCount[row.awayTeamId] = (rawCount[row.awayTeamId] ?? 0) + 1;
    totalHomeGoals += row.weight * row.homeGoals;
    totalAwayGoals += row.weight * row.awayGoals;
    totalWeight += row.weight;
    push(asHome, row.homeTeamId, row);
    push(asAway, row.awayTeamId, row);
  }

  const teamIds = Object.keys(rawCount);
  const attack: Record<string, number> = {};
  const defence: Record<string, number> = {};
  for (const teamId of teamIds) {
    attack[teamId] = 0;
    defence[teamId] = 0;
  }

  if (rows.length === 0) {
    return {
      mu: Math.log(1.35),
      homeAdvantage: Math.log(1.25),
      attack,
      defence,
      matchCount: rawCount,
      effectiveSample: weightSum,
      asOf: asOf.toISOString(),
      matchesUsed: 0,
      halfLifeDays,
    };
  }

  const goalsPerWeightedMatch = (totalHomeGoals + totalAwayGoals) / (2 * Math.max(totalWeight, 1e-9));
  let mu = Math.log(Math.max(goalsPerWeightedMatch, 0.2));
  let homeAdvantage = Math.log(
    clamp((totalHomeGoals + 1e-6) / (totalAwayGoals + 1e-6), 0.7, 2.2),
  ) * 0.6;

  const attackOf = (teamId: string) => attack[teamId] ?? 0;
  const defenceOf = (teamId: string) => defence[teamId] ?? 0;

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    // Attack: expected goals for each team with its own attack term removed.
    const nextAttack: Record<string, number> = {};
    for (const teamId of teamIds) {
      let expected = 0;
      for (const row of asHome.get(teamId) ?? []) {
        expected += row.weight * Math.exp(mu + homeAdvantage - defenceOf(row.awayTeamId));
      }
      for (const row of asAway.get(teamId) ?? []) {
        expected += row.weight * Math.exp(mu - defenceOf(row.homeTeamId));
      }
      const observed = goalsFor[teamId] ?? 0;
      nextAttack[teamId] = Math.log(clamp((observed + 0.5) / (expected + 0.5), 0.2, 5));
    }

    // Defence: expected concessions with this team's own defence term removed, negated
    // because a higher defence parameter means fewer goals conceded.
    const nextDefence: Record<string, number> = {};
    for (const teamId of teamIds) {
      let expected = 0;
      for (const row of asHome.get(teamId) ?? []) {
        expected += row.weight * Math.exp(mu + homeAdvantage + attackOf(row.awayTeamId));
      }
      for (const row of asAway.get(teamId) ?? []) {
        expected += row.weight * Math.exp(mu + attackOf(row.homeTeamId));
      }
      const observed = goalsAgainst[teamId] ?? 0;
      nextDefence[teamId] = -Math.log(clamp((observed + 0.5) / (expected + 0.5), 0.2, 5));
    }

    // Damped sweep keeps small samples stable.
    const damping = 0.8;
    for (const teamId of teamIds) {
      attack[teamId] = attackOf(teamId) * (1 - damping) + nextAttack[teamId] * damping;
      defence[teamId] = defenceOf(teamId) * (1 - damping) + nextDefence[teamId] * damping;
    }

    // Re-estimate the level and home advantage against realised weighted goals.
    let expectedHome = 0;
    let expectedAway = 0;
    for (const row of rows) {
      expectedHome +=
        row.weight * Math.exp(mu + homeAdvantage + attackOf(row.homeTeamId) - defenceOf(row.awayTeamId));
      expectedAway += row.weight * Math.exp(mu + attackOf(row.awayTeamId) - defenceOf(row.homeTeamId));
    }
    if (expectedHome > 0 && expectedAway > 0) {
      const homeResidual = Math.log((totalHomeGoals + 1e-6) / (expectedHome + 1e-6));
      const awayResidual = Math.log((totalAwayGoals + 1e-6) / (expectedAway + 1e-6));
      mu += 0.5 * (homeResidual + awayResidual);
      homeAdvantage += 0.5 * (homeResidual - awayResidual);
      homeAdvantage = clamp(homeAdvantage, 0.02, 0.5);
    }

    // Centre the parameters. Centring shifts the linear predictor by (+meanAttack - meanDefence),
    // so mu absorbs exactly that to leave fitted goal rates unchanged.
    const meanAttack = mean(teamIds.map(attackOf));
    const meanDefence = mean(teamIds.map(defenceOf));
    for (const teamId of teamIds) {
      attack[teamId] = attackOf(teamId) - meanAttack;
      defence[teamId] = defenceOf(teamId) - meanDefence;
    }
    mu += meanAttack - meanDefence;
    mu = clamp(mu, Math.log(0.6), Math.log(2.2));
  }

  // Shrink small samples toward the league average to avoid over-reacting to two matches.
  for (const teamId of teamIds) {
    const effective = weightSum[teamId] ?? 0;
    const shrink = effective / (effective + priorMatches);
    attack[teamId] = attackOf(teamId) * shrink;
    defence[teamId] = defenceOf(teamId) * shrink;
  }

  return {
    mu,
    homeAdvantage,
    attack,
    defence,
    matchCount: rawCount,
    effectiveSample: weightSum,
    asOf: asOf.toISOString(),
    matchesUsed: rows.length,
    halfLifeDays,
  };
}

export interface ExpectedGoals {
  home: number;
  away: number;
}

export function expectedGoals(
  model: StrengthModel,
  homeTeamId: string,
  awayTeamId: string,
  neutralVenue = false,
): ExpectedGoals {
  const attackHome = model.attack[homeTeamId] ?? 0;
  const defenceHome = model.defence[homeTeamId] ?? 0;
  const attackAway = model.attack[awayTeamId] ?? 0;
  const defenceAway = model.defence[awayTeamId] ?? 0;
  const homeEdge = neutralVenue ? 0 : model.homeAdvantage;

  return {
    home: clamp(Math.exp(model.mu + homeEdge + attackHome - defenceAway), 0.05, 6),
    away: clamp(Math.exp(model.mu + attackAway - defenceHome), 0.05, 6),
  };
}

export interface EloOptions {
  asOf: Date;
  k?: number;
  homeAdvantagePoints?: number;
  initialRating?: number;
}

export interface EloResult {
  ratings: Record<string, number>;
  matchCounts: Record<string, number>;
  matchesUsed: number;
}

/**
 * Elo with a controlled goal-difference multiplier. Competition strength and neutral
 * venues are not applied yet; both are recorded as future calibration work.
 */
export function computeElo(matches: HistoricalMatch[], options: EloOptions): EloResult {
  const k = options.k ?? 20;
  const homeAdvantagePoints = options.homeAdvantagePoints ?? 65;
  const initialRating = options.initialRating ?? 1500;
  const asOf = options.asOf;

  const ratings: Record<string, number> = {};
  const counts: Record<string, number> = {};

  const ordered = matches
    .filter((match) => new Date(match.kickoffAt).getTime() < asOf.getTime())
    .slice()
    .sort((a, b) => new Date(a.kickoffAt).getTime() - new Date(b.kickoffAt).getTime());

  const ratingOf = (teamId: string) => ratings[teamId] ?? initialRating;

  for (const match of ordered) {
    const homeRating = ratingOf(match.homeTeamId);
    const awayRating = ratingOf(match.awayTeamId);
    const expectedHome = 1 / (1 + Math.pow(10, (awayRating - (homeRating + homeAdvantagePoints)) / 400));
    const scoreHome = match.homeGoals > match.awayGoals ? 1 : match.homeGoals === match.awayGoals ? 0.5 : 0;
    const goalDifference = Math.abs(match.homeGoals - match.awayGoals);
    const multiplier =
      goalDifference <= 1 ? 1 : goalDifference === 2 ? 1.5 : Math.min((11 + goalDifference) / 8, 2.5);

    ratings[match.homeTeamId] = homeRating + k * multiplier * (scoreHome - expectedHome);
    ratings[match.awayTeamId] = awayRating + k * multiplier * (1 - scoreHome - (1 - expectedHome));
    counts[match.homeTeamId] = (counts[match.homeTeamId] ?? 0) + 1;
    counts[match.awayTeamId] = (counts[match.awayTeamId] ?? 0) + 1;
  }

  for (const teamId of Object.keys(counts)) {
    if (!(teamId in ratings)) ratings[teamId] = initialRating;
  }

  return { ratings, matchCounts: counts, matchesUsed: ordered.length };
}

export function eloExpectedHomeScore(homeRating: number, awayRating: number, homeAdvantagePoints = 65): number {
  return 1 / (1 + Math.pow(10, (awayRating - (homeRating + homeAdvantagePoints)) / 400));
}

export function buildForm(
  matches: HistoricalMatch[],
  teamId: string,
  asOf: Date,
  halfLifeDays = 90,
  limit = 10,
): FormSummary {
  const recent = matches
    .filter(
      (match) =>
        (match.homeTeamId === teamId || match.awayTeamId === teamId) &&
        new Date(match.kickoffAt).getTime() < asOf.getTime(),
    )
    .slice()
    .sort((a, b) => new Date(b.kickoffAt).getTime() - new Date(a.kickoffAt).getTime())
    .slice(0, limit);

  let weightSum = 0;
  let points = 0;
  let goalsFor = 0;
  let goalsAgainst = 0;
  const results: FormEntry[] = [];

  for (const match of recent) {
    const isHome = match.homeTeamId === teamId;
    const scored = isHome ? match.homeGoals : match.awayGoals;
    const conceded = isHome ? match.awayGoals : match.homeGoals;
    const weight = decayWeight(daysBetween(new Date(match.kickoffAt), asOf), halfLifeDays);
    const outcome: FormEntry["result"] = scored > conceded ? "W" : scored === conceded ? "D" : "L";

    weightSum += weight;
    points += weight * (outcome === "W" ? 3 : outcome === "D" ? 1 : 0);
    goalsFor += weight * scored;
    goalsAgainst += weight * conceded;
    results.push({
      kickoffAt: match.kickoffAt,
      opponentId: isHome ? match.awayTeamId : match.homeTeamId,
      home: isHome,
      goalsFor: scored,
      goalsAgainst: conceded,
      result: outcome,
    });
  }

  const safeWeight = Math.max(weightSum, 1e-9);
  return {
    matches: recent.length,
    weightedPointsPerGame: points / safeWeight,
    weightedGoalsFor: goalsFor / safeWeight,
    weightedGoalsAgainst: goalsAgainst / safeWeight,
    results,
  };
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((total, value) => total + value, 0) / values.length;
}
