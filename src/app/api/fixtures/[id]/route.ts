import { NextResponse } from "next/server";
import { getFixtureView } from "@/lib/data/store";
import { fixtureSummary } from "@/lib/api/serialize";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = getFixtureView(id);

  if (!view) {
    return NextResponse.json({ error: "Fixture not found." }, { status: 404 });
  }

  return NextResponse.json({ fixture: fixtureSummary(view) });
}
