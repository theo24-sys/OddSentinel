import { NextResponse } from "next/server";
import { getActionableRecommendations, getDataAvailability, getRecommendations } from "@/lib/data/store";
import { recommendationPayload } from "@/lib/api/serialize";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const availability = await getDataAvailability();
  if (!availability.available) {
    return NextResponse.json({ error: availability.error }, { status: availability.status });
  }
  const url = new URL(request.url);
  const scope = url.searchParams.get("scope") ?? "all";
  const rows = scope === "actionable" ? await getActionableRecommendations() : await getRecommendations();

  return NextResponse.json({
    count: rows.length,
    scope,
    recommendations: rows.map(recommendationPayload),
  });
}
