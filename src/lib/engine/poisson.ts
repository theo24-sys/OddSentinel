/**
 * Poisson goal model and the Dixon-Coles low-score correction.
 *
 * All functions here are pure. No I/O, no provider calls, no AI.
 */

export const MAX_GOALS = 8;

const LOG_FACTORIAL: number[] = (() => {
  const out = [0];
  for (let i = 1; i <= 30; i += 1) out.push(out[i - 1] + Math.log(i));
  return out;
})();

export function logPoissonPmf(k: number, mu: number): number {
  if (k < 0) return Number.NEGATIVE_INFINITY;
  const safeMu = Math.max(mu, 1e-9);
  const factorial = LOG_FACTORIAL[k] ?? LOG_FACTORIAL[LOG_FACTORIAL.length - 1];
  return -safeMu + k * Math.log(safeMu) - factorial;
}

export function poissonPmf(k: number, mu: number): number {
  return Math.exp(logPoissonPmf(k, mu));
}

/**
 * Dixon-Coles tau adjustment (Dixon & Coles, 1997).
 *
 * tau(0,0) = 1 - lambdaHome*lambdaAway*rho
 * tau(0,1) = 1 + lambdaHome*rho
 * tau(1,0) = 1 + lambdaAway*rho
 * tau(1,1) = 1 - rho
 *
 * Note: the ODDSINTEL formula reference sheet lists the 0-1 and 1-0 cells with the
 * home and away means transposed. This implementation follows the published model,
 * which is the version the likelihood fit below is consistent with.
 */
export function dixonColesTau(
  homeGoals: number,
  awayGoals: number,
  lambdaHome: number,
  lambdaAway: number,
  rho: number,
): number {
  if (homeGoals === 0 && awayGoals === 0) return 1 - lambdaHome * lambdaAway * rho;
  if (homeGoals === 0 && awayGoals === 1) return 1 + lambdaHome * rho;
  if (homeGoals === 1 && awayGoals === 0) return 1 + lambdaAway * rho;
  if (homeGoals === 1 && awayGoals === 1) return 1 - rho;
  return 1;
}

export interface ScoreMatrix {
  /** probabilities[homeGoals][awayGoals], normalised so the sum is 1 */
  probabilities: number[][];
  lambdaHome: number;
  lambdaAway: number;
  rho: number;
  /** mass retained by the 0..MAX_GOALS truncation before normalisation */
  retainedMass: number;
  maxGoals: number;
}

export function buildScoreMatrix(
  lambdaHome: number,
  lambdaAway: number,
  rho: number,
  maxGoals: number = MAX_GOALS,
): ScoreMatrix {
  const homePmf: number[] = [];
  const awayPmf: number[] = [];
  for (let goals = 0; goals <= maxGoals; goals += 1) {
    homePmf.push(poissonPmf(goals, lambdaHome));
    awayPmf.push(poissonPmf(goals, lambdaAway));
  }

  const raw: number[][] = [];
  let total = 0;
  for (let h = 0; h <= maxGoals; h += 1) {
    const row: number[] = [];
    for (let a = 0; a <= maxGoals; a += 1) {
      const tau = Math.max(0, dixonColesTau(h, a, lambdaHome, lambdaAway, rho));
      const probability = homePmf[h] * awayPmf[a] * tau;
      row.push(probability);
      total += probability;
    }
    raw.push(row);
  }

  if (!(total > 0)) {
    throw new Error("Score matrix collapsed to zero mass; check expected goals and rho.");
  }

  const probabilities = raw.map((row) => row.map((probability) => probability / total));
  return { probabilities, lambdaHome, lambdaAway, rho, retainedMass: total, maxGoals };
}

export interface RhoFitSample {
  lambdaHome: number;
  lambdaAway: number;
  homeGoals: number;
  awayGoals: number;
  weight: number;
}

/**
 * Grid-search rho by maximising the weighted log-likelihood of observed scorelines.
 * The reference sheet's rho is fitted here rather than hard-coded, which is the
 * difference between a validated model and an arbitrary constant.
 */
export function fitRho(
  samples: RhoFitSample[],
  options: { min?: number; max?: number; step?: number; maxGoals?: number } = {},
): { rho: number; logLikelihood: number; samples: number } {
  const min = options.min ?? -0.18;
  const max = options.max ?? 0.18;
  const step = options.step ?? 0.01;
  const maxGoals = options.maxGoals ?? MAX_GOALS;

  let bestRho = 0;
  let bestLogLikelihood = Number.NEGATIVE_INFINITY;

  if (samples.length === 0) {
    return { rho: 0, logLikelihood: Number.NEGATIVE_INFINITY, samples: 0 };
  }

  for (let rho = min; rho <= max + 1e-9; rho += step) {
    const candidate = Math.round(rho * 1000) / 1000;
    let logLikelihood = 0;
    let valid = true;

    for (const sample of samples) {
      const h = Math.min(sample.homeGoals, maxGoals);
      const a = Math.min(sample.awayGoals, maxGoals);
      const tau = dixonColesTau(h, a, sample.lambdaHome, sample.lambdaAway, candidate);
      if (tau <= 0) {
        valid = false;
        break;
      }
      const probability = poissonPmf(h, sample.lambdaHome) * poissonPmf(a, sample.lambdaAway) * tau;
      if (!(probability > 0) || !Number.isFinite(probability)) {
        valid = false;
        break;
      }
      logLikelihood += sample.weight * Math.log(probability);
    }

    if (valid && logLikelihood > bestLogLikelihood) {
      bestLogLikelihood = logLikelihood;
      bestRho = candidate;
    }
  }

  return { rho: bestRho, logLikelihood: bestLogLikelihood, samples: samples.length };
}
