/**
 * Bet builder maths.
 *
 * Combined odds multiply; combined probability only multiplies when selections are
 * independent. Football selections inside the same fixture are correlated, so the coupon
 * refuses to publish a combined probability for them and flags the limitation instead.
 */

import type { RecommendationView } from "@/lib/data/store";
import { combinedOdds, combinedProbability } from "./value";

export interface CouponRequest {
  fixtureId: string;
  market: string;
  selection: string;
  line: number | null;
}

export interface CouponLeg {
  fixtureId: string;
  fixture: string;
  competition: string;
  market: string;
  marketName: string;
  selection: string;
  label: string;
  line: number | null;
  odds: number;
  probability: number;
  expectedValue: number | null;
  bookmaker: string | null;
  kickoffAt: string;
}

export interface CouponResult {
  legs: CouponLeg[];
  combinedOdds: number;
  independentProbability: number;
  /** null when any two legs share a fixture */
  combinedProbability: number | null;
  combinedExpectedValue: number | null;
  correlatedFixtures: string[];
  warnings: string[];
  missing: CouponRequest[];
}

function keyOf(request: CouponRequest): string {
  return `${request.fixtureId}|${request.market}|${request.selection}|${request.line ?? "na"}`;
}

export function buildCoupon(requests: CouponRequest[], recommendations: RecommendationView[]): CouponResult {
  const index = new Map<string, RecommendationView>();
  for (const row of recommendations) {
    index.set(
      keyOf({ fixtureId: row.fixtureId, market: row.market, selection: row.selection, line: row.line }),
      row,
    );
  }

  const legs: CouponLeg[] = [];
  const missing: CouponRequest[] = [];

  for (const request of requests) {
    const row = index.get(keyOf(request));
    if (!row || row.observedOdds === null) {
      missing.push(request);
      continue;
    }
    legs.push({
      fixtureId: row.fixtureId,
      fixture: `${row.homeTeam} vs ${row.awayTeam}`,
      competition: row.competitionName,
      market: row.market,
      marketName: row.marketName,
      selection: row.selection,
      label: row.selectionLabel,
      line: row.line,
      odds: row.observedOdds,
      probability: row.probability,
      expectedValue: row.expectedValue,
      bookmaker: row.bookmaker,
      kickoffAt: row.kickoffAt,
    });
  }

  const fixtureCounts = new Map<string, number>();
  for (const leg of legs) fixtureCounts.set(leg.fixtureId, (fixtureCounts.get(leg.fixtureId) ?? 0) + 1);
  const correlatedFixtures = [...fixtureCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([fixtureId]) => fixtureId);

  const warnings: string[] = [];
  if (legs.length === 0) {
    warnings.push("No priced selections were selected.");
  }
  if (correlatedFixtures.length > 0) {
    warnings.push(
      "Two or more selections come from the same fixture. Those outcomes are correlated, so a combined probability is not published.",
    );
  }
  if (legs.length >= 6) {
    warnings.push("Long coupons multiply risk quickly; a high payout is not a high-probability opportunity.");
  }
  if (missing.length > 0) {
    warnings.push(`${missing.length} selection(s) had no valid price and were excluded.`);
  }

  const odds = legs.length === 0 ? 0 : combinedOdds(legs.map((leg) => leg.odds));
  const independent = legs.length === 0 ? 0 : combinedProbability(legs.map((leg) => leg.probability));

  return {
    legs,
    combinedOdds: Number.isFinite(odds) ? Math.round(odds * 100) / 100 : 0,
    independentProbability: independent,
    combinedProbability: correlatedFixtures.length === 0 && legs.length > 0 ? independent : null,
    combinedExpectedValue:
      correlatedFixtures.length === 0 && legs.length > 0 && odds > 0 ? independent * odds - 1 : null,
    correlatedFixtures,
    warnings,
    missing,
  };
}
