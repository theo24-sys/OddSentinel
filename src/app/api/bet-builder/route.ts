import { NextResponse } from "next/server";
import { z } from "zod";
import { getActionableRecommendations, getDataAvailability, getRecommendations } from "@/lib/data/store";
import { buildCoupon } from "@/lib/engine/coupon";
import { generateBettingInstructions } from "@/lib/groq/analysis";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  selections: z
    .array(
      z.object({
        fixtureId: z.string().min(1),
        market: z.string().min(1),
        selection: z.string().min(1),
        line: z.number().nullable(),
      }),
    )
    .min(1, "Select at least one market.")
    .max(12, "Coupons are limited to 12 selections."),
});

export async function POST(request: Request) {
  const availability = await getDataAvailability();
  if (!availability.available) {
    return NextResponse.json({ error: availability.error }, { status: availability.status });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request.", issues: parsed.error.issues.map((issue) => issue.message) },
      { status: 422 },
    );
  }

  const rows = await getRecommendations();
  const actionable = new Set(
    (await getActionableRecommendations()).map(
      (row) => `${row.fixtureId}|${row.market}|${row.selection}|${row.line ?? "na"}`,
    ),
  );

  const eligible = parsed.data.selections.filter((selection) =>
    actionable.has(`${selection.fixtureId}|${selection.market}|${selection.selection}|${selection.line ?? "na"}`),
  );

  const coupon = buildCoupon(eligible, rows);
  const instructions = await generateBettingInstructions(coupon, rows);

  return NextResponse.json(
    {
      coupon,
      instructions,
      excluded: parsed.data.selections.filter(
        (selection) =>
          !actionable.has(`${selection.fixtureId}|${selection.market}|${selection.selection}|${selection.line ?? "na"}`),
      ),
      note: "Only selections the engine classified as value are priced into the coupon.",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
