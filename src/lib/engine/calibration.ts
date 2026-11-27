/**
 * Evaluation metrics and result settlement.
 *
 * Used by the backtest and by the performance centre. Settlement is explicit about
 * pushes and void results: an Asian handicap push is not a loss.
 */

export type Settlement = "win" | "loss" | "push" | "void" | "pending";

export interface SettleInput {
  market: string;
  selection: string;
  line: number | null;
  homeScore: number;
  awayScore: number;
}

export function settleSelection(input: SettleInput): Settlement {
  const { homeScore: h, awayScore: a, line } = input;

  switch (input.market) {
    case "1x2": {
      const actual = h > a ? "home" : h === a ? "draw" : "away";
      return input.selection === actual ? "win" : "loss";
    }
    case "double_chance": {
      if (input.selection === "home_or_draw") return h >= a ? "win" : "loss";
      if (input.selection === "home_or_away") return h !== a ? "win" : "loss";
      if (input.selection === "draw_or_away") return a >= h ? "win" : "loss";
      return "void";
    }
    case "over_under": {
      if (line === null) return "void";
      const total = h + a;
      if (total === line) return "push";
      const over = total > line;
      return (input.selection === "over" && over) || (input.selection === "under" && !over) ? "win" : "loss";
    }
    case "btts": {
      const both = h > 0 && a > 0;
      return (input.selection === "yes" && both) || (input.selection === "no" && !both) ? "win" : "loss";
    }
    case "team_totals": {
      if (line === null) return "void";
      const goals = input.selection.startsWith("home") ? h : a;
      if (goals === line) return "push";
      const over = goals > line;
      const wantedOver = input.selection.endsWith("over");
      return wantedOver === over ? "win" : "loss";
    }
    case "correct_score": {
      return input.selection === `${h}-${a}` ? "win" : "loss";
    }
    case "asian_handicap":
    case "european_handicap": {
      if (line === null) return "void";
      const margin = input.selection === "home" ? h - a + line : a - h + line;
      if (Math.abs(margin) < 1e-9) {
        return input.market === "european_handicap" ? "loss" : "push";
      }
      return margin > 0 ? "win" : "loss";
    }
    default:
      return "void";
  }
}

export function brierScore(probabilities: Record<string, number>, actual: string): number {
  let sum = 0;
  for (const [selection, probability] of Object.entries(probabilities)) {
    const observed = selection === actual ? 1 : 0;
    sum += Math.pow(probability - observed, 2);
  }
  return sum;
}

export function logLoss(probabilityOfActual: number): number {
  const clamped = Math.min(Math.max(probabilityOfActual, 1e-6), 1 - 1e-6);
  return -Math.log(clamped);
}

export interface CalibrationBin {
  lower: number;
  upper: number;
  count: number;
  meanPredicted: number;
  observedRate: number;
}

export function reliabilityBins(
  samples: { probability: number; hit: boolean }[],
  binCount = 5,
): CalibrationBin[] {
  const bins: CalibrationBin[] = [];
  for (let index = 0; index < binCount; index += 1) {
    const lower = index / binCount;
    const upper = (index + 1) / binCount;
    const inBin = samples.filter(
      (sample) => sample.probability >= lower && (sample.probability < upper || index === binCount - 1),
    );
    const count = inBin.length;
    bins.push({
      lower,
      upper,
      count,
      meanPredicted: count === 0 ? 0 : inBin.reduce((sum, s) => sum + s.probability, 0) / count,
      observedRate: count === 0 ? 0 : inBin.filter((s) => s.hit).length / count,
    });
  }
  return bins;
}

/** Flat-stake return for a settled selection at decimal odds. */
export function settledReturn(settlement: Settlement, decimalOdds: number, stake = 1): number {
  switch (settlement) {
    case "win":
      return stake * decimalOdds;
    case "push":
    case "void":
      return stake;
    case "loss":
      return 0;
    default:
      return 0;
  }
}
