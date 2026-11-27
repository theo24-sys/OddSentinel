/**
 * Market derivation from a scoreline matrix.
 *
 * Every supported market is derived from the same joint goal distribution, so the
 * derived prices are internally consistent (over + under = 1, double chance equals the
 * sum of its two 1X2 legs, and so on). Consistency is asserted in scripts/engine-check.ts.
 */

import type { ScoreMatrix } from "./poisson";

export interface MatchOutcomes {
  home: number;
  draw: number;
  away: number;
}

export function oneXTwo(matrix: ScoreMatrix): MatchOutcomes {
  let home = 0;
  let draw = 0;
  let away = 0;
  const grid = matrix.probabilities;
  for (let h = 0; h < grid.length; h += 1) {
    for (let a = 0; a < grid[h].length; a += 1) {
      const probability = grid[h][a];
      if (h > a) home += probability;
      else if (h === a) draw += probability;
      else away += probability;
    }
  }
  return { home, draw, away };
}

export interface DoubleChance {
  homeOrDraw: number;
  homeOrAway: number;
  drawOrAway: number;
}

export function doubleChance(outcomes: MatchOutcomes): DoubleChance {
  return {
    homeOrDraw: outcomes.home + outcomes.draw,
    homeOrAway: outcomes.home + outcomes.away,
    drawOrAway: outcomes.draw + outcomes.away,
  };
}

/** P(total goals > line). Lines are typically x.5 so pushes are impossible. */
export function totalOver(matrix: ScoreMatrix, line: number): number {
  let probability = 0;
  const grid = matrix.probabilities;
  for (let h = 0; h < grid.length; h += 1) {
    for (let a = 0; a < grid[h].length; a += 1) {
      if (h + a > line) probability += grid[h][a];
    }
  }
  return probability;
}

export function bttsYes(matrix: ScoreMatrix): number {
  let probability = 0;
  const grid = matrix.probabilities;
  for (let h = 1; h < grid.length; h += 1) {
    for (let a = 1; a < grid[h].length; a += 1) {
      probability += grid[h][a];
    }
  }
  return probability;
}

/** P(side scores > line). */
export function teamTotalOver(matrix: ScoreMatrix, side: "home" | "away", line: number): number {
  let probability = 0;
  const grid = matrix.probabilities;
  for (let h = 0; h < grid.length; h += 1) {
    for (let a = 0; a < grid[h].length; a += 1) {
      const goals = side === "home" ? h : a;
      if (goals > line) probability += grid[h][a];
    }
  }
  return probability;
}

export function correctScores(matrix: ScoreMatrix, limit = 8): { score: string; probability: number }[] {
  const rows: { score: string; probability: number }[] = [];
  const grid = matrix.probabilities;
  for (let h = 0; h < grid.length; h += 1) {
    for (let a = 0; a < grid[h].length; a += 1) {
      rows.push({ score: `${h}-${a}`, probability: grid[h][a] });
    }
  }
  return rows.sort((left, right) => right.probability - left.probability).slice(0, limit);
}

export interface HandicapOutcome {
  win: number;
  push: number;
  lose: number;
}

/**
 * Asian handicap: the line is added to the selected side's score. A margin of exactly
 * zero is a push and the stake is returned, which is why value must be settlement-aware.
 * Quarter lines (-0.25, -0.75) are deliberately not offered.
 */
export function asianHandicap(
  matrix: ScoreMatrix,
  side: "home" | "away",
  line: number,
): HandicapOutcome {
  let win = 0;
  let push = 0;
  let lose = 0;
  const grid = matrix.probabilities;
  for (let h = 0; h < grid.length; h += 1) {
    for (let a = 0; a < grid[h].length; a += 1) {
      const margin = side === "home" ? h - a + line : a - h + line;
      if (Math.abs(margin) < 1e-9) push += grid[h][a];
      else if (margin > 0) win += grid[h][a];
      else lose += grid[h][a];
    }
  }
  return { win, push, lose };
}

/**
 * European handicap: integer lines, and the adjusted draw is a real outcome rather
 * than a push.
 */
export function europeanHandicap(
  matrix: ScoreMatrix,
  side: "home" | "away",
  line: number,
): HandicapOutcome {
  let win = 0;
  let draw = 0;
  let lose = 0;
  const grid = matrix.probabilities;
  for (let h = 0; h < grid.length; h += 1) {
    for (let a = 0; a < grid[h].length; a += 1) {
      const margin = side === "home" ? h - a + line : a - h + line;
      if (margin === 0) draw += grid[h][a];
      else if (margin > 0) win += grid[h][a];
      else lose += grid[h][a];
    }
  }
  return { win, push: draw, lose };
}

/** Selection probabilities for markets as published to the UI. */
export function selectionProbabilities(matrix: ScoreMatrix): Record<string, number> {
  const outcomes = oneXTwo(matrix);
  const dc = doubleChance(outcomes);
  const totals: Record<string, number> = {};
  for (const line of [1.5, 2.5, 3.5]) {
    const over = totalOver(matrix, line);
    totals[`over_${line}`] = over;
    totals[`under_${line}`] = 1 - over;
  }
  const btts = bttsYes(matrix);
  return {
    home: outcomes.home,
    draw: outcomes.draw,
    away: outcomes.away,
    home_or_draw: dc.homeOrDraw,
    home_or_away: dc.homeOrAway,
    draw_or_away: dc.drawOrAway,
    ...totals,
    btts_yes: btts,
    btts_no: 1 - btts,
  };
}
