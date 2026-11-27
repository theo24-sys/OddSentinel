import { NextResponse } from "next/server";
import { getAggregatePerformance } from "@/lib/data/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const performance = getAggregatePerformance();

  return NextResponse.json({
    method: "chronological walk-forward backtest; each fixture is predicted using only earlier matches",
    aggregate: {
      "1x2": performance.result,
      over_under_2_5: performance.overUnder25,
      btts: performance.btts,
    },
    model_comparison: {
      independent_poisson: performance.modelComparison.independentPoisson,
      dixon_coles: performance.modelComparison.dixonColes,
    },
    calibration: performance.calibration,
    competitions: performance.reports.map((report) => ({
      competition_id: report.competitionId,
      evaluation_window_start: report.evaluationWindowStart,
      result: report.result,
      over_under_2_5: report.overUnder25,
      btts: report.btts,
      draws: report.draws,
    })),
    caveat:
      "All numbers come from the simulated demo dataset. They show that the measurement pipeline works; they are not evidence of real-world performance.",
  });
}
