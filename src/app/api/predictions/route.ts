import { NextResponse } from "next/server";
import { getFixtureView, getFixtureViews } from "@/lib/data/store";
import { predictionPayload } from "@/lib/api/serialize";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const fixtureId = url.searchParams.get("fixture");

  if (fixtureId) {
    const view = getFixtureView(fixtureId);
    if (!view) return NextResponse.json({ error: "Fixture not found." }, { status: 404 });
    return NextResponse.json({ prediction: predictionPayload(view.prediction) });
  }

  return NextResponse.json({
    count: getFixtureViews().length,
    predictions: getFixtureViews().map((view) => predictionPayload(view.prediction)),
  });
}
