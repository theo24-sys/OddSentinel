import { NextResponse } from "next/server";
import { generateDailyBrief } from "@/lib/groq/analysis";
import { getDataAvailability } from "@/lib/data/store";

export const dynamic = "force-dynamic";

export async function POST() {
  const availability = await getDataAvailability();
  if (!availability.available) {
    return NextResponse.json({ error: availability.error }, { status: availability.status });
  }
  const brief = await generateDailyBrief();
  return NextResponse.json(brief, { headers: { "Cache-Control": "no-store" } });
}
