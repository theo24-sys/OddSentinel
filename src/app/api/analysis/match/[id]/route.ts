import { NextResponse } from "next/server";
import { generateMatchAnalysis } from "@/lib/groq/analysis";

export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const analysis = await generateMatchAnalysis(id);

  if (!analysis) {
    return NextResponse.json({ error: "Fixture not found." }, { status: 404 });
  }

  return NextResponse.json(analysis, {
    headers: { "Cache-Control": "no-store" },
  });
}
