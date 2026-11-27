import { NextResponse } from "next/server";
import { generateMatchAnalysis } from "@/lib/groq/analysis";
import { getDataAvailability, getFixtureView } from "@/lib/data/store";

export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const availability = await getDataAvailability();
  if (!availability.available) {
    return NextResponse.json({ error: availability.error }, { status: availability.status });
  }
  const view = await getFixtureView(id);
  if (!view) return NextResponse.json({ error: "Fixture not found." }, { status: 404 });
  if (!view.prediction) {
    return NextResponse.json(
      { error: "Analysis unavailable until 60 real historical matches are available for this competition." },
      { status: 409 },
    );
  }
  const analysis = await generateMatchAnalysis(id);

  if (!analysis) {
    return NextResponse.json({ error: "Fixture not found." }, { status: 404 });
  }

  return NextResponse.json(analysis, {
    headers: { "Cache-Control": "no-store" },
  });
}
