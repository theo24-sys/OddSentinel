/**
 * Provider selection and failover assembly.
 *
 * Football and odds each get a chain of up to three independent APIs, ordered by priority. A
 * chain call never throws at the page: when every live provider is exhausted it falls back to
 * the simulated dataset and marks the result `degraded`, so the UI can say exactly which API
 * served the data and whether it was the first choice.
 */

import type {
  Competition,
  Fixture,
  HistoricalMatch,
  MarketKey,
  OddsSnapshot,
  Team,
  TeamStatisticsSnapshot,
} from "@/lib/domain/types";
import { createApiFootballOddsProvider, createApiFootballProvider } from "./api-football";
import { PROVIDER_CATALOG, keyPool } from "./catalog";
import { runProviderChain, type ChainEntry } from "./chain";
import { demoFootballProvider, demoOddsProvider } from "./demo";
import { ProviderChainExhausted } from "./errors";
import { registerProvider, snapshotProviders, type ProviderSnapshot } from "./limits";
import { createFootballDataProvider } from "./football-data";
import { createSportmonksOddsProvider, createSportmonksProvider } from "./sportmonks";
import { createTheOddsApiProvider } from "./the-odds-api";
import type { FixtureReference, FootballProvider, OddsProvider, ProviderAttempt, ProviderResult } from "./types";

type FootballEntry = ChainEntry<FootballProvider>;
type OddsEntry = ChainEntry<OddsProvider>;

function byPriority<T>(left: ChainEntry<T>, right: ChainEntry<T>): number {
  return left.meta.priority - right.meta.priority;
}

function buildFootballEntries(): FootballEntry[] {
  const entries: FootballEntry[] = [];
  const apiFootballKeys = keyPool(PROVIDER_CATALOG["api-football"]);
  if (apiFootballKeys.length > 0) {
    entries.push({
      meta: PROVIDER_CATALOG["api-football"],
      keyCount: apiFootballKeys.length,
      client: createApiFootballProvider(apiFootballKeys),
    });
  }
  const sportmonksTokens = keyPool(PROVIDER_CATALOG.sportmonks);
  if (sportmonksTokens.length > 0) {
    entries.push({
      meta: PROVIDER_CATALOG.sportmonks,
      keyCount: sportmonksTokens.length,
      client: createSportmonksProvider(sportmonksTokens),
    });
  }
  const footballDataTokens = keyPool(PROVIDER_CATALOG["football-data"]);
  if (footballDataTokens.length > 0) {
    entries.push({
      meta: PROVIDER_CATALOG["football-data"],
      keyCount: footballDataTokens.length,
      client: createFootballDataProvider(footballDataTokens),
    });
  }
  return entries.sort(byPriority);
}

function buildOddsEntries(): OddsEntry[] {
  const entries: OddsEntry[] = [];
  const oddsApiKeys = keyPool(PROVIDER_CATALOG["the-odds-api"]);
  if (oddsApiKeys.length > 0) {
    entries.push({
      meta: PROVIDER_CATALOG["the-odds-api"],
      keyCount: oddsApiKeys.length,
      client: createTheOddsApiProvider(oddsApiKeys),
    });
  }
  const apiFootballOddsKeys = keyPool(PROVIDER_CATALOG["api-football-odds"]);
  if (apiFootballOddsKeys.length > 0) {
    entries.push({
      meta: PROVIDER_CATALOG["api-football-odds"],
      keyCount: apiFootballOddsKeys.length,
      client: createApiFootballOddsProvider(apiFootballOddsKeys),
    });
  }
  const sportmonksOddsTokens = keyPool(PROVIDER_CATALOG["sportmonks-odds"]);
  if (sportmonksOddsTokens.length > 0) {
    entries.push({
      meta: PROVIDER_CATALOG["sportmonks-odds"],
      keyCount: sportmonksOddsTokens.length,
      client: createSportmonksOddsProvider(sportmonksOddsTokens),
    });
  }
  return entries.sort(byPriority);
}

function demoAttempt(detail: string): ProviderAttempt {
  return { providerId: "demo", providerName: "Simulated feed", outcome: "success", durationMs: 0, detail };
}

function exhaustedAttempts(caught: ProviderChainExhausted): ProviderAttempt[] {
  return caught.failures.map((failure) => ({
    providerId: failure.providerId,
    providerName: failure.providerId,
    outcome: "failed" as const,
    durationMs: 0,
    failureKind: failure.kind,
    detail: failure.message,
  }));
}

class ChainFootballProvider implements FootballProvider {
  readonly id = "football-chain";
  readonly displayName = "Football provider chain (automatic failover)";

  constructor(
    private readonly entries: FootballEntry[],
    private readonly fallback: FootballProvider,
  ) {}

  private async run<T>(
    operation: string,
    call: (client: FootballProvider) => Promise<ProviderResult<T>>,
    fallback: () => Promise<ProviderResult<T>>,
  ): Promise<ProviderResult<T>> {
    if (this.entries.length === 0) {
      const result = await fallback();
      return {
        ...result,
        source: "demo",
        degraded: true,
        attempts: [demoAttempt("no live football credentials configured")],
      };
    }
    try {
      return await runProviderChain({ capability: "football", operation, entries: this.entries, task: call });
    } catch (caught) {
      if (!(caught instanceof ProviderChainExhausted)) throw caught;
      const result = await fallback();
      return {
        ...result,
        source: "demo",
        degraded: true,
        attempts: [...exhaustedAttempts(caught), demoAttempt("simulated feed after chain exhaustion")],
      };
    }
  }

  getCompetitions(): Promise<ProviderResult<Competition[]>> {
    return this.run("getCompetitions", (client) => client.getCompetitions(), () => this.fallback.getCompetitions());
  }
  getTeams(competitionId: string): Promise<ProviderResult<Team[]>> {
    return this.run("getTeams", (client) => client.getTeams(competitionId), () => this.fallback.getTeams(competitionId));
  }
  getFixtures(from: Date, to: Date): Promise<ProviderResult<Fixture[]>> {
    return this.run("getFixtures", (client) => client.getFixtures(from, to), () => this.fallback.getFixtures(from, to));
  }
  getFixture(externalId: string): Promise<ProviderResult<Fixture | null>> {
    return this.run("getFixture", (client) => client.getFixture(externalId), () => this.fallback.getFixture(externalId));
  }
  getTeamStatistics(teamId: string): Promise<ProviderResult<TeamStatisticsSnapshot | null>> {
    return this.run(
      "getTeamStatistics",
      (client) => client.getTeamStatistics(teamId),
      () => this.fallback.getTeamStatistics(teamId),
    );
  }
  getResults(from: Date, to: Date): Promise<ProviderResult<HistoricalMatch[]>> {
    return this.run("getResults", (client) => client.getResults(from, to), () => this.fallback.getResults(from, to));
  }
  getLineups(fixtureId: string): Promise<ProviderResult<unknown[]>> {
    return this.run("getLineups", (client) => client.getLineups(fixtureId), () => this.fallback.getLineups(fixtureId));
  }
}

class ChainOddsProvider implements OddsProvider {
  readonly id = "odds-chain";
  readonly displayName = "Odds provider chain (automatic failover)";

  constructor(
    private readonly entries: OddsEntry[],
    private readonly fallback: OddsProvider,
  ) {}

  private async run(
    operation: string,
    call: (client: OddsProvider) => Promise<ProviderResult<OddsSnapshot[]>>,
    fallback: () => Promise<ProviderResult<OddsSnapshot[]>>,
  ): Promise<ProviderResult<OddsSnapshot[]>> {
    if (this.entries.length === 0) {
      const result = await fallback();
      return {
        ...result,
        source: "demo",
        degraded: true,
        attempts: [demoAttempt("no live odds credentials configured")],
      };
    }
    try {
      return await runProviderChain({ capability: "odds", operation, entries: this.entries, task: call });
    } catch (caught) {
      if (!(caught instanceof ProviderChainExhausted)) throw caught;
      const result = await fallback();
      return {
        ...result,
        source: "demo",
        degraded: true,
        attempts: [...exhaustedAttempts(caught), demoAttempt("simulated prices after chain exhaustion")],
      };
    }
  }

  getOdds(ref: FixtureReference): Promise<ProviderResult<OddsSnapshot[]>> {
    return this.run("getOdds", (client) => client.getOdds(ref), () => this.fallback.getOdds(ref));
  }
  getMarketOdds(ref: FixtureReference, market: MarketKey): Promise<ProviderResult<OddsSnapshot[]>> {
    return this.run(
      "getMarketOdds",
      (client) => client.getMarketOdds(ref, market),
      () => this.fallback.getMarketOdds(ref, market),
    );
  }
}

export interface ProviderSelection {
  football: FootballProvider;
  odds: OddsProvider;
  isLive: boolean;
  notice: string;
}

interface ProviderCache {
  selection: ProviderSelection;
  footballEntries: FootballEntry[];
  oddsEntries: OddsEntry[];
}

const globalForProviders = globalThis as unknown as { __oddsintelProviders?: ProviderCache };

function build(): ProviderCache {
  const footballEntries = buildFootballEntries();
  const oddsEntries = buildOddsEntries();
  const hasLiveFootball = footballEntries.length > 0;
  const hasLiveOdds = oddsEntries.length > 0;
  const isLive = hasLiveFootball || hasLiveOdds;

  const keySummary = [...footballEntries, ...oddsEntries]
    .filter((entry) => (entry.keyCount ?? 1) > 1)
    .map((entry) => `${entry.meta.name}: ${entry.keyCount} keys`)
    .join(", ");

  const notice = !isLive
    ? "No live football or odds credentials are configured, so every fixture, result and price below comes from the deterministic simulated dataset. Add API_FOOTBALL_KEY, SPORTMONKS_API_TOKEN, FOOTBALL_DATA_TOKEN and ODDS_API_KEY to enable the three-provider fallback chain."
    : `Failover chain active: ${footballEntries.length}/3 football APIs and ${oddsEntries.length}/3 odds APIs configured. Requests use the first healthy provider and automatically move to the next on a rate limit, exhausted quota or outage${
        keySummary.length > 0 ? `. Key pools: ${keySummary}` : ""
      }${
        hasLiveFootball && hasLiveOdds ? "" : "; capabilities without credentials still use the simulated dataset"
      }.`;

  return {
    footballEntries,
    oddsEntries,
    selection: {
      football: new ChainFootballProvider(footballEntries, demoFootballProvider),
      odds: new ChainOddsProvider(oddsEntries, demoOddsProvider),
      isLive,
      notice,
    },
  };
}

function cache(): ProviderCache {
  if (!globalForProviders.__oddsintelProviders) globalForProviders.__oddsintelProviders = build();
  return globalForProviders.__oddsintelProviders;
}

export function getProviders(): ProviderSelection {
  return cache().selection;
}

export interface ProviderStatusReport {
  isLive: boolean;
  notice: string;
  providers: ProviderSnapshot[];
  order: { football: string[]; odds: string[] };
  configured: { football: string[]; odds: string[] };
  simulatedFallback: boolean;
}

/** Health and quota snapshot for the data-pipeline view. */
export function getProviderStatus(): ProviderStatusReport {
  for (const meta of Object.values(PROVIDER_CATALOG)) registerProvider(meta, keyPool(meta).length);
  const cached = cache();
  const providers = snapshotProviders();
  const configuredFootball = cached.footballEntries.map((entry) => entry.meta.id);
  const configuredOdds = cached.oddsEntries.map((entry) => entry.meta.id);
  return {
    isLive: cached.selection.isLive,
    notice: cached.selection.notice,
    providers,
    order: {
      football: providers.filter((provider) => provider.capability === "football").map((provider) => provider.id),
      odds: providers.filter((provider) => provider.capability === "odds").map((provider) => provider.id),
    },
    configured: { football: configuredFootball, odds: configuredOdds },
    simulatedFallback: configuredFootball.length === 0 || configuredOdds.length === 0,
  };
}

export type { FixtureReference, FootballProvider, OddsProvider, ProviderAttempt, ProviderResult };
