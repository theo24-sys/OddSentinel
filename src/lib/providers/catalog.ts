/**
 * Provider registry.
 *
 * Three independent football APIs and three independent odds APIs, each with its own key and its
 * own quota. Priority is the failover order: when the first provider reports a rate limit, an
 * exhausted quota or an outage, the chain moves to the next one.
 */

import type { ProviderLimits, ProviderMeta } from "./limits";

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const value = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function limits(prefix: string, perMinute: number, perDay: number): ProviderLimits {
  return {
    perMinute: intEnv(`${prefix}_MINUTE_LIMIT`, perMinute),
    perDay: intEnv(`${prefix}_DAILY_LIMIT`, perDay),
    reserve: intEnv(`${prefix}_RESERVE`, 1),
  };
}

export const PROVIDER_CATALOG = {
  "api-football": {
    id: "api-football",
    name: "API-Football (API-Sports)",
    capability: "football",
    priority: 10,
    // Free tier is 100 requests/day and 30/minute; stay conservative by default.
    limits: limits("API_FOOTBALL", 10, 100),
    envKeys: ["API_FOOTBALL_KEY"],
    docsUrl: "https://www.api-football.com/documentation",
  },
  sportmonks: {
    id: "sportmonks",
    name: "Sportmonks Football v3",
    capability: "football",
    priority: 20,
    limits: limits("SPORTMONKS", 30, 1000),
    envKeys: ["SPORTMONKS_API_TOKEN"],
    docsUrl: "https://docs.sportmonks.com/football",
  },
  "football-data": {
    id: "football-data",
    name: "football-data.org v4",
    capability: "football",
    priority: 30,
    // Free tier allows 10 requests/minute.
    limits: limits("FOOTBALL_DATA", 10, 1000),
    envKeys: ["FOOTBALL_DATA_TOKEN"],
    docsUrl: "https://www.football-data.org/documentation/quickstart",
  },
  "the-odds-api": {
    id: "the-odds-api",
    name: "The Odds API v4",
    capability: "odds",
    priority: 10,
    limits: limits("ODDS_API", 20, 500),
    envKeys: ["ODDS_API_KEY"],
    docsUrl: "https://the-odds-api.com/liveapi/guides/v4/",
  },
  "api-football-odds": {
    id: "api-football-odds",
    name: "API-Football odds",
    capability: "odds",
    priority: 20,
    // Shares the API-Football key, so it also shares that key's daily quota.
    limits: limits("API_FOOTBALL_ODDS", 10, 100),
    envKeys: ["API_FOOTBALL_KEY"],
    docsUrl: "https://www.api-football.com/documentation",
  },
  "sportmonks-odds": {
    id: "sportmonks-odds",
    name: "Sportmonks pre-match odds",
    capability: "odds",
    priority: 30,
    limits: limits("SPORTMONKS_ODDS", 30, 1000),
    envKeys: ["SPORTMONKS_API_TOKEN"],
    docsUrl: "https://docs.sportmonks.com/football/endpoints-and-entities/endpoints/odds",
  },
} satisfies Record<string, ProviderMeta>;

export type ProviderId = keyof typeof PROVIDER_CATALOG;

export const FOOTBALL_CHAIN_ORDER: ProviderId[] = ["api-football", "sportmonks", "football-data"];
export const ODDS_CHAIN_ORDER: ProviderId[] = ["the-odds-api", "api-football-odds", "sportmonks-odds"];

/**
 * Every credential configured for one provider, in rotation order.
 *
 * A plan can hold several keys for the same API, each with its own quota. Set them either as a
 * comma-separated list in the base variable (`ODDS_API_KEY=key1,key2,key3`) or as numbered
 * extras (`ODDS_API_KEY_2`, `_3`, ...). Duplicates are dropped so a shared key is never counted
 * twice. The failover chain rotates through this pool before it gives up on the provider.
 */
export function keyPool(meta: ProviderMeta): string[] {
  const names = meta.envKeys.flatMap((name) => [name, `${name}_2`, `${name}_3`, `${name}_4`, `${name}_5`]);
  const keys = names
    .flatMap((name) => (process.env[name] ?? "").split(/[,\s]+/))
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  return [...new Set(keys)];
}
