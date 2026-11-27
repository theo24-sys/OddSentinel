/**
 * Competition-level model fit: strength parameters, Elo ratings and the Dixon-Coles rho.
 *
 * Fitting is strictly point-in-time: `asOf` excludes every match at or after it, which is
 * what prevents future-data leakage in the backtest.
 */

import type { HistoricalMatch } from "@/lib/domain/types";
import type { EngineConfig } from "./config";
import { fitRho, type RhoFitSample } from "./poisson";
import {
  computeElo,
  decayWeight,
  daysBetween,
  expectedGoals,
  fitStrength,
  type EloResult,
  type StrengthModel,
} from "./strength";

export interface LeagueModel {
  competitionId: string;
  asOf: string;
  strength: StrengthModel;
  elo: EloResult;
  rho: number;
  rhoLogLikelihood: number;
  rhoFitted: boolean;
  matchesUsed: number;
  halfLifeDays: number;
  modelVersion: string;
}

export function fitLeagueModel(
  matches: HistoricalMatch[],
  competitionId: string,
  asOf: Date,
  config: EngineConfig,
): LeagueModel {
  const inScope = matches.filter(
    (match) => match.competitionId === competitionId && new Date(match.kickoffAt).getTime() < asOf.getTime(),
  );

  const strength = fitStrength(inScope, {
    asOf,
    halfLifeDays: config.halfLifeDays,
    priorMatches: config.priorMatches,
  });

  const elo = computeElo(inScope, { asOf });

  let rho = 0;
  let rhoLogLikelihood = Number.NEGATIVE_INFINITY;
  let rhoFitted = false;

  if (config.rhoOverride !== null) {
    rho = config.rhoOverride;
  } else if (inScope.length >= 30) {
    const samples: RhoFitSample[] = inScope.map((match) => {
      const goals = expectedGoals(strength, match.homeTeamId, match.awayTeamId);
      return {
        lambdaHome: goals.home,
        lambdaAway: goals.away,
        homeGoals: match.homeGoals,
        awayGoals: match.awayGoals,
        weight: decayWeight(daysBetween(new Date(match.kickoffAt), asOf), config.halfLifeDays * 0.5),
      };
    });
    const fit = fitRho(samples, { maxGoals: config.maxGoals });
    rho = fit.rho;
    rhoLogLikelihood = fit.logLikelihood;
    rhoFitted = fit.samples > 0;
  }

  return {
    competitionId,
    asOf: asOf.toISOString(),
    strength,
    elo,
    rho,
    rhoLogLikelihood,
    rhoFitted,
    matchesUsed: inScope.length,
    halfLifeDays: config.halfLifeDays,
    modelVersion: config.modelVersion,
  };
}
