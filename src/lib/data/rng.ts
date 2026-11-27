/** Deterministic PRNG so the demo dataset is identical across renders. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export interface Rng {
  next(): number;
  normal(mean?: number, sd?: number): number;
  poisson(lambda: number): number;
  between(min: number, max: number): number;
}

export function createRng(seed: number | string): Rng {
  const numericSeed = typeof seed === "string" ? hashString(seed) : seed;
  const next = mulberry32(numericSeed);

  return {
    next,
    normal(mean = 0, sd = 1): number {
      // Box-Muller
      const u1 = Math.max(next(), 1e-9);
      const u2 = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    },
    poisson(lambda: number): number {
      const safeLambda = Math.min(Math.max(lambda, 0.05), 6);
      const limit = Math.exp(-safeLambda);
      let probability = 1;
      let goals = 0;
      do {
        goals += 1;
        probability *= next();
      } while (probability > limit && goals < 15);
      return goals - 1;
    },
    between(min: number, max: number): number {
      return min + next() * (max - min);
    },
  };
}
