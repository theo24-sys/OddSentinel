import { NextResponse } from "next/server";
import { getProviderStatus } from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  const status = getProviderStatus();
  return NextResponse.json(status, {
    headers: { "cache-control": "no-store" },
  });
}
