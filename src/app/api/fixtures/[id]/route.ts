import { NextResponse } from "next/server";
import { getDataAvailability, getFixtureView } from "@/lib/data/store";
import { fixtureSummary } from "@/lib/api/serialize";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const availability = await getDataAvailability();
  if (!availability.available) {
    return NextResponse.json({ error: availability.error }, { status: availability.status });
  }
  const view = await getFixtureView(id);

  if (!view) {
    return NextResponse.json({ error: "Fixture not found." }, { status: 404 });
  }

  return NextResponse.json({ fixture: fixtureSummary(view) });
}
