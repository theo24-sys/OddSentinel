/**
 * The Odds API v4 — api.the-odds-api.com/v4.
 *
 * Auth: `apiKey` query parameter. Usage is reported per request in `x-requests-remaining`,
 * which `providerFetch` records.
 *
 * The Odds API keys events by its own id and by sport key, so a fixture reference must carry
 * `oddsApiSportKey` and `oddsApiEventId`. Resolving those is part of ingestion (team-name,
 * kickoff-time matching); when they are missing this adapter reports `unsupported` and the
 * chain tries the next odds provider instead.
 */

import type { MarketKey, OddsSnapshot } from "@/lib/domain/types";
import { PROVIDER_CATALOG } from "./catalog";
import { ProviderFailure } from "./errors";
import { providerFetch } from "./http";
import { currentKey } from "./limits";
import type { FixtureReference, OddsProvider, ProviderResult } from "./types";

const BASE_URL = process.env.ODDS_API_BASE_URL ?? "https://api.the-odds-api.com/v4";
const PROVIDER_ID = "the-odds-api";

interface OddsApiEvent {
  id: string;
  sport_key: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers?: {
    key: string;
    title: string;
    last_update?: string;
    markets?: {
      key: string;
      outcomes?: { name: string; price: number; point?: number }[];
    }[];
  }[];
}

function sameTeam(left: string, right: string): boolean {
  const normalise = (value: string) =>
    value
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\b(fc|afc|cf|sc|ac|club|city|united|utd)\b/g, "")
      .replace(/[^a-z0-9]/g, "");
  return normalise(left) === normalise(right);
}

export function createTheOddsApiProvider(apiKeys: readonly string[]): OddsProvider {
  const meta = PROVIDER_CATALOG["the-odds-api"];

  async function fetchEvent(ref: FixtureReference): Promise<OddsApiEvent> {
    if (!ref.oddsApiSportKey || !ref.oddsApiEventId) {
      throw new ProviderFailure({
        providerId: PROVIDER_ID,
        operation: "getOdds",
        kind: "unsupported",
        detail: "fixture reference has no oddsApiSportKey/oddsApiEventId",
      });
    }
    const response = await providerFetch({
      providerId: PROVIDER_ID,
      operation: "getOdds",
      url: `${BASE_URL}/sports/${encodeURIComponent(ref.oddsApiSportKey)}/odds?regions=eu,uk&markets=h2h,totals&oddsFormat=decimal&apiKey=${encodeURIComponent(currentKey(PROVIDER_ID, apiKeys))}`,
    });
    const events = Array.isArray(response.body) ? (response.body as OddsApiEvent[]) : [];
    const event = events.find((candidate) => candidate.id === ref.oddsApiEventId);
    if (!event) {
      throw new ProviderFailure({
        providerId: PROVIDER_ID,
        operation: "getOdds",
        kind: "not_found",
        detail: `event ${ref.oddsApiEventId} is not in the ${ref.oddsApiSportKey} feed`,
      });
    }
    return event;
  }

  function mapEvent(ref: FixtureReference, event: OddsApiEvent): OddsSnapshot[] {
    const capturedAt = new Date().toISOString();
    const snapshots: OddsSnapshot[] = [];

    for (const bookmaker of event.bookmakers ?? []) {
      for (const market of bookmaker.markets ?? []) {
        for (const outcome of market.outcomes ?? []) {
          const price = outcome.price;
          if (!Number.isFinite(price) || price <= 1) continue;

          if (market.key === "h2h") {
            const selection = sameTeam(outcome.name, event.home_team)
              ? "home"
              : sameTeam(outcome.name, event.away_team)
                ? "away"
                : outcome.name.toLowerCase() === "draw"
                  ? "draw"
                  : null;
            if (!selection) continue;
            snapshots.push({
              id: `${PROVIDER_ID}:${event.id}:${bookmaker.key}:1x2:${selection}`,
              fixtureId: ref.fixtureId,
              bookmaker: bookmaker.title,
              market: "1x2",
              selection,
              line: null,
              oddsDecimal: price,
              capturedAt,
              source: PROVIDER_ID,
              isVerified: false,
              isSuspended: false,
            });
            continue;
          }

          if (market.key === "totals") {
            const line = typeof outcome.point === "number" ? outcome.point : null;
            const selection = outcome.name.toLowerCase() === "over" ? "over" : outcome.name.toLowerCase() === "under" ? "under" : null;
            if (!selection || line === null) continue;
            snapshots.push({
              id: `${PROVIDER_ID}:${event.id}:${bookmaker.key}:over_under:${selection}:${line}`,
              fixtureId: ref.fixtureId,
              bookmaker: bookmaker.title,
              market: "over_under",
              selection,
              line,
              oddsDecimal: price,
              capturedAt,
              source: PROVIDER_ID,
              isVerified: false,
              isSuspended: false,
            });
          }
        }
      }
    }
    return snapshots;
  }

  return {
    id: meta.id,
    displayName: meta.name,
    async getOdds(ref: FixtureReference): Promise<ProviderResult<OddsSnapshot[]>> {
      const event = await fetchEvent(ref);
      return {
        data: mapEvent(ref, event),
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: 1,
      };
    },
    async getMarketOdds(ref: FixtureReference, market: MarketKey): Promise<ProviderResult<OddsSnapshot[]>> {
      const event = await fetchEvent(ref);
      return {
        data: mapEvent(ref, event).filter((snapshot) => snapshot.market === market),
        source: PROVIDER_ID,
        fetchedAt: new Date().toISOString(),
        requestsUsed: 1,
      };
    },
  };
}
