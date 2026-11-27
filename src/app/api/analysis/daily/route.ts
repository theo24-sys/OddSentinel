import { NextResponse } from "next/server";
import { generateDailyBrief } from "@/lib/groq/analysis";

export const dynamic = "force-dynamic";

export async function POST() {
  const brief = await generateDailyBrief();
  return NextResponse.json(brief, { headers: { "Cache-Control": "no-store" } });
}
