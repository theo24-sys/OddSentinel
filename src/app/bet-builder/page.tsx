import Link from "next/link";
import { getActionableRecommendations } from "@/lib/data/store";
import { BetBuilder, type BetBuilderOption } from "@/components/bet-builder";

export const dynamic = "force-dynamic";

export default async function BetBuilderPage() {
  const recommendations = await getActionableRecommendations();

  const options: BetBuilderOption[] = recommendations.slice(0, 80).map((row) => ({
    key: `${row.fixtureId}|${row.market}|${row.selection}|${row.line ?? "na"}`,
    fixtureId: row.fixtureId,
    fixture: `${row.homeTeam} vs ${row.awayTeam}`,
    competition: row.competitionName,
    market: row.market,
    marketName: row.marketName,
    selection: row.selection,
    line: row.line,
    label: row.selectionLabel,
    odds: row.observedOdds ?? 0,
    probability: row.probability,
    expectedValue: row.expectedValue,
  }));

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-verify-600/80">Coupon maths</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight md:text-3xl">Bet builder</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-500">
          Combined odds simply multiply. Combined probability only multiplies when the legs are independent — so the
          builder refuses to quote a probability for correlated legs inside the same fixture.
        </p>
      </header>

      <BetBuilder options={options} />

      <div className="rounded-lg border border-ink-900/12 bg-surface px-5 py-4 text-xs leading-relaxed text-ink-600">
        <p className="font-medium text-ink-800">A long coupon is not a better bet.</p>
        <p className="mt-1">
          Eight legs at 60% each is a 1.7% chance of landing, whatever the payout says. Value only survives if every leg
          is independently priced in your favour, and correlation can quietly destroy that assumption.{" "}
          <Link href="/opportunities" className="text-verify-700 hover:text-verify-700">
            See the individual board
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
