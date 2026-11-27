import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runLiveIngestion } from "@/lib/data/ingest";
import { ProviderChainExhausted } from "@/lib/providers/errors";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function redactProviderDetail(detail: string): string {
  let redacted = detail;
  for (const [name, value] of Object.entries(process.env)) {
    if (!value || !/(?:KEY|TOKEN|SECRET|PASSWORD|AUTH)/i.test(name)) continue;
    redacted = redacted.split(value).join("[REDACTED]");
    redacted = redacted.split(encodeURIComponent(value)).join("[REDACTED]");
  }
  return redacted
    .replace(
      /((?:api[_-]?token|api[_-]?key|authorization|x-apisports-key)\s*[:=]\s*["']?)[^&\s"'`]+/gi,
      "$1[REDACTED]",
    )
    .slice(0, 240);
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  }
  const expected = Buffer.from(`Bearer ${secret}`);
  const provided = Buffer.from(request.headers.get("authorization") ?? "");
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const report = await runLiveIngestion();
    return NextResponse.json({ ok: true, ...report }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected ingestion failure.";
    if (error instanceof ProviderChainExhausted) {
      console.error(
        "Live data provider failures:",
        JSON.stringify({
          capability: error.capability,
          operation: error.operation,
          failures: error.failures.map((failure) => ({
            providerId: failure.providerId,
            kind: failure.kind,
            status: failure.status ?? null,
            detail: redactProviderDetail(failure.detail),
          })),
        }),
      );
    } else {
      console.error("Live data ingestion failed:", message);
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
