import { NextResponse } from "next/server";
import { getFixtureViews } from "@/lib/data/store";
import { fixtureSummary } from "@/lib/api/serialize";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const competitionId = url.searchParams.get("competition");
  const limit = Number(url.searchParams.get("limit") ?? "50");

  const views = getFixtureViews().filter(
    (view) => !competitionId || view.competition.id === competitionId,
  );

  return NextResponse.json({
    count: views.length,
    fixtures: views.slice(0, Number.isFinite(limit) ? Math.min(Math.max(limit, 1), 200) : 50).map(fixtureSummary),
  });
}
