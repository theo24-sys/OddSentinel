import { NextResponse } from "next/server";
import { getDataAvailability, getFixtureView, getFixtureViews } from "@/lib/data/store";
import type { MatchPrediction } from "@/lib/engine/predict";
import { predictionPayload } from "@/lib/api/serialize";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const availability = await getDataAvailability();
  if (!availability.available) {
    return NextResponse.json({ error: availability.error }, { status: availability.status });
  }
  const url = new URL(request.url);
  const fixtureId = url.searchParams.get("fixture");

  if (fixtureId) {
    const view = await getFixtureView(fixtureId);
    if (!view) return NextResponse.json({ error: "Fixture not found." }, { status: 404 });
    if (!view.prediction) {
      return NextResponse.json(
        { error: "Prediction unavailable: at least 60 real historical matches are required for this competition." },
        { status: 409 },
      );
    }
    return NextResponse.json({ prediction: predictionPayload(view.prediction) });
  }

  const views = await getFixtureViews();
  const predictions = views.filter(
    (view): view is typeof view & { prediction: MatchPrediction } => view.prediction !== null,
  );
  return NextResponse.json({
    count: predictions.length,
    predictions: predictions.map((view) => predictionPayload(view.prediction)),
  });
}
