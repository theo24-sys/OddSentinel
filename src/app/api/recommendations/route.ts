import { NextResponse } from "next/server";
import { getActionableRecommendations, getRecommendations } from "@/lib/data/store";
import { recommendationPayload } from "@/lib/api/serialize";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const scope = url.searchParams.get("scope") ?? "all";
  const rows = scope === "actionable" ? getActionableRecommendations() : getRecommendations();

  return NextResponse.json({
    count: rows.length,
    scope,
    recommendations: rows.map(recommendationPayload),
  });
}
