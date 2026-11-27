/**
 * Provider failover acceptance checks.
 *
 * These exercise the chain without any network access: a fake client either succeeds or throws a
 * classified ProviderFailure, and the checks assert that quota, cooldown and failover behave as
 * documented. Run with `bun run check:providers`.
 */

import { ProviderChainExhausted, ProviderFailure, classifyStatus } from "../src/lib/providers/errors";
import { runProviderChain } from "../src/lib/providers/chain";
import { getProviderStatus } from "../src/lib/providers";
import { createSportmonksProvider } from "../src/lib/providers/sportmonks";
import {
  isAvailable,
  recordAttempt,
  recordFailure,
  recordSuccess,
  registerProvider,
  resetProvider,
  rotateKey,
  snapshotProviders,
  type ProviderMeta,
} from "../src/lib/providers/limits";
import type { ProviderResult } from "../src/lib/providers/types";

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, detail?: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failed += 1;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function meta(id: string, priority: number, perMinute = 60, perDay = 1000): ProviderMeta {
  return {
    id,
    name: id,
    capability: "football",
    priority,
    limits: { perMinute, perDay, reserve: 1 },
    envKeys: [`${id.toUpperCase()}_KEY`],
    docsUrl: "https://example.com",
  };
}

interface FakeClient {
  id: string;
  mode: "ok" | "rate_limit" | "server" | "unauthorized";
}

function fakeResult(client: FakeClient): ProviderResult<string> {
  return { data: `from-${client.id}`, source: client.id, fetchedAt: new Date().toISOString(), requestsUsed: 1 };
}

function task(client: FakeClient): Promise<ProviderResult<string>> {
  switch (client.mode) {
    case "ok":
      return Promise.resolve(fakeResult(client));
    case "rate_limit":
      return Promise.reject(
        new ProviderFailure({
          providerId: client.id,
          operation: "fixtures",
          kind: "rate_limit",
          status: 429,
          retryAfterMs: 30_000,
        }),
      );
    case "server":
      return Promise.reject(
        new ProviderFailure({ providerId: client.id, operation: "fixtures", kind: "server", status: 503 }),
      );
    case "unauthorized":
      return Promise.reject(
        new ProviderFailure({ providerId: client.id, operation: "fixtures", kind: "unauthorized", status: 401 }),
      );
  }
}

async function main(): Promise<void> {
  console.log("Provider failover checks");

  // ---- status classification ----
  check("429 classifies as rate_limit", classifyStatus(429) === "rate_limit");
  check("401 classifies as unauthorized", classifyStatus(401) === "unauthorized");
  check("404 classifies as not_found", classifyStatus(404) === "not_found");
  check("503 classifies as server", classifyStatus(503) === "server");
  check("418 classifies as invalid_response", classifyStatus(418) === "invalid_response");

  // ---- primary provider is used when healthy ----
  const primaryMeta = meta("primary", 10);
  const secondaryMeta = meta("secondary", 20);
  registerProvider(primaryMeta);
  registerProvider(secondaryMeta);

  const primary: FakeClient = { id: "primary", mode: "ok" };
  const secondary: FakeClient = { id: "secondary", mode: "ok" };

  const first = await runProviderChain({
    capability: "football",
    operation: "fixtures",
    entries: [
      { meta: secondaryMeta, client: secondary },
      { meta: primaryMeta, client: primary },
    ],
    task,
  });
  check("priority order wins over array order", first.data === "from-primary");
  check("healthy call is not marked degraded", first.degraded === false);
  check("attempt log records one success", first.attempts?.length === 1 && first.attempts[0]?.outcome === "success");

  // ---- rate limit fails over to the second provider ----
  resetProvider("primary");
  resetProvider("secondary");
  primary.mode = "rate_limit";
  secondary.mode = "ok";

  const failover = await runProviderChain({
    capability: "football",
    operation: "fixtures",
    entries: [
      { meta: primaryMeta, client: primary },
      { meta: secondaryMeta, client: secondary },
    ],
    task,
  });
  check("rate-limited provider fails over", failover.data === "from-secondary");
  check("failover result is degraded", failover.degraded === true);
  check(
    "attempt log shows failure then success",
    failover.attempts?.length === 2 &&
      failover.attempts[0]?.outcome === "failed" &&
      failover.attempts[0]?.failureKind === "rate_limit" &&
      failover.attempts[1]?.outcome === "success",
  );
  check("rate-limited provider is now cooling", isAvailable("primary") === false);

  // ---- cooling provider is skipped, not called ----
  const skipped = await runProviderChain({
    capability: "football",
    operation: "fixtures",
    entries: [
      { meta: primaryMeta, client: primary },
      { meta: secondaryMeta, client: secondary },
    ],
    task,
  });
  check("cooling provider is skipped", skipped.attempts?.[0]?.outcome === "skipped");
  check("skipped provider does not block the request", skipped.data === "from-secondary");

  // ---- every provider failing raises an exhausted chain ----
  resetProvider("primary");
  resetProvider("secondary");
  primary.mode = "server";
  secondary.mode = "rate_limit";
  let exhausted: unknown = null;
  try {
    await runProviderChain({
      capability: "football",
      operation: "fixtures",
      entries: [
        { meta: primaryMeta, client: primary },
        { meta: secondaryMeta, client: secondary },
      ],
      task,
    });
  } catch (caught) {
    exhausted = caught;
  }
  check("all-failed chain raises ProviderChainExhausted", exhausted instanceof ProviderChainExhausted);
  check(
    "exhausted error keeps both failures",
    exhausted instanceof ProviderChainExhausted && exhausted.failures.length === 2,
  );

  let unconfigured: unknown = null;
  try {
    await runProviderChain({
      capability: "football",
      operation: "fixtures",
      entries: [],
      task,
    });
  } catch (caught) {
    unconfigured = caught;
  }
  check(
    "empty provider chain rejects without synthetic fallback",
    unconfigured instanceof ProviderChainExhausted && unconfigured.failures.length === 0,
  );
  check("provider status never advertises a simulated fallback", getProviderStatus().simulatedFallback === false);

  // ---- per-minute budget is enforced without a network call ----
  const budgetId = "budget";
  const budgetMeta = meta(budgetId, 10, 3, 100);
  registerProvider(budgetMeta);
  recordAttempt(budgetId);
  recordSuccess(budgetId, 12, { remainingMinute: 2, remainingDay: 99 });
  check("budget provider available above its reserve", isAvailable(budgetId));
  recordAttempt(budgetId);
  recordSuccess(budgetId, 12, { remainingMinute: 1, remainingDay: 99 });
  check("budget provider blocked at its reserve", isAvailable(budgetId) === false);

  // ---- provider-reported remaining quota wins over local counting ----
  const headerId = "header-quota";
  registerProvider(meta(headerId, 10, 1000, 1000));
  recordAttempt(headerId);
  recordSuccess(headerId, 20, { remainingDay: 0 });
  check("reported remaining=0 exhausts the provider", isAvailable(headerId) === false);
  const headerSnapshot = snapshotProviders().find((provider) => provider.id === headerId);
  check("snapshot reports exhausted state", headerSnapshot?.state === "exhausted");

  // ---- repeated outages open a longer circuit ----
  const outageId = "outage";
  registerProvider(meta(outageId, 10, 1000, 1000));
  const outageFailure = new ProviderFailure({
    providerId: outageId,
    operation: "fixtures",
    kind: "server",
    status: 503,
  });
  recordAttempt(outageId);
  recordFailure(outageId, outageFailure);
  const firstCooldown = snapshotProviders().find((provider) => provider.id === outageId)?.cooldownSeconds ?? 0;
  recordAttempt(outageId);
  recordFailure(outageId, outageFailure);
  recordAttempt(outageId);
  recordFailure(outageId, outageFailure);
  const thirdCooldown = snapshotProviders().find((provider) => provider.id === outageId)?.cooldownSeconds ?? 0;
  check("first outage backs off ~30s", firstCooldown >= 28 && firstCooldown <= 32, `got ${firstCooldown}s`);
  check("third outage opens the circuit (~10m)", thirdCooldown >= 595 && thirdCooldown <= 600, `got ${thirdCooldown}s`);

  // ---- auth failure parks the provider for 30 minutes ----
  const authId = "auth";
  registerProvider(meta(authId, 10, 1000, 1000));
  recordAttempt(authId);
  recordFailure(
    authId,
    new ProviderFailure({ providerId: authId, operation: "fixtures", kind: "unauthorized", status: 401 }),
  );
  const authCooldown = snapshotProviders().find((provider) => provider.id === authId)?.cooldownSeconds ?? 0;
  check("auth failure pauses the provider ~30m", authCooldown >= 1790 && authCooldown <= 1800, `got ${authCooldown}s`);

  // ---- a limited key rotates to the next key before the provider is parked ----
  const poolId = "pool";
  registerProvider(meta(poolId, 10, 1000, 1000), 3);
  recordAttempt(poolId);
  const absorbed = recordFailure(
    poolId,
    new ProviderFailure({ providerId: poolId, operation: "fixtures", kind: "rate_limit", status: 429 }),
  );
  check("rate-limited key rotates instead of parking the provider", absorbed === true && isAvailable(poolId));
  check(
    "rotation moves to key 2 of 3",
    snapshotProviders().find((provider) => provider.id === poolId)?.activeKey === 1,
  );
  check("snapshot reports the credential pool size", snapshotProviders().find((p) => p.id === poolId)?.keyCount === 3);

  // ---- rotation is bounded, so a spent pool still trips the cooldown ----
  const boundedId = "bounded";
  registerProvider(meta(boundedId, 10, 1000, 1000), 3);
  let rotations = 0;
  for (let index = 0; index < 5; index += 1) {
    recordAttempt(boundedId);
    const rotated = recordFailure(
      boundedId,
      new ProviderFailure({ providerId: boundedId, operation: "fixtures", kind: "quota_exhausted" }),
    );
    if (rotated) rotations += 1;
  }
  check("rotation stops once every key is spent", rotations === 3, `rotated ${rotations} times`);
  check("a spent pool parks the provider", isAvailable(boundedId) === false);
  check("a single key never rotates", rotateKey("bounded") === false && rotateKey("primary") === false);

  // ---- the chain retries the same provider on a fresh key instead of failing over ----
  const rotationMeta = meta("rotation", 10, 1000, 1000);
  registerProvider(rotationMeta, 3);
  const rotationClient: FakeClient = { id: "rotation", mode: "rate_limit" };
  let rotationCalls = 0;
  const rotationTask = (client: FakeClient): Promise<ProviderResult<string>> => {
    rotationCalls += 1;
    if (rotationCalls === 1) {
      return Promise.reject(
        new ProviderFailure({
          providerId: client.id,
          operation: "fixtures",
          kind: "rate_limit",
          status: 429,
          retryAfterMs: 1_000,
        }),
      );
    }
    return Promise.resolve(fakeResult(client));
  };
  const rotated = await runProviderChain({
    capability: "football",
    operation: "fixtures",
    entries: [{ meta: rotationMeta, keyCount: 3, client: rotationClient }],
    task: rotationTask,
  });
  check("chain succeeds on the second key of the same provider", rotated.data === "from-rotation" && rotationCalls === 2);
  check("key rotation is logged in the attempt log", /rotated to key 2\/3/.test(rotated.attempts?.[0]?.detail ?? ""));

  // ---- Sportmonks uses supported date-range paths and caps each request at 100 days ----
  const originalFetch = globalThis.fetch;
  const requestUrls: string[] = [];
  resetProvider("sportmonks");
  globalThis.fetch = async (input) => {
    const url = String(input);
    requestUrls.push(url);
    const page = new URL(url).searchParams.get("page");
    const leaguePage = url.includes("/leagues?");
    const data = leaguePage
      ? [
          {
            id: page === "1" ? 271 : 272,
            name: page === "1" ? "League A" : "League B",
            current_season: { id: page === "1" ? 27897 : 27898, name: "2026" },
          },
        ]
      : url.includes("/teams/seasons/27897")
        ? [{ id: 445, name: "Team A", short_code: "TA" }]
        : [];
    return new Response(
      JSON.stringify({ data, meta: { pagination: { has_more: leaguePage && page === "1" } } }),
      {
      status: 200,
      headers: { "content-type": "application/json" },
      },
    );
  };
  try {
    const sportmonks = createSportmonksProvider(["test-token"]);
    await sportmonks.getFixtures(new Date("2026-01-01T00:00:00Z"), new Date("2026-01-15T00:00:00Z"));
    check(
      "Sportmonks fixtures use the between endpoint",
      requestUrls[0]?.includes("/fixtures/between/2026-01-01/2026-01-15") === true &&
        !requestUrls[0]?.includes("filters="),
    );

    requestUrls.length = 0;
    const competitions = await sportmonks.getCompetitions();
    check("Sportmonks league metadata paginates at 50 per page", competitions.data.length === 2);
    check(
      "Sportmonks includes current season metadata",
      requestUrls[0]?.includes("include=country;currentSeason") === true,
    );
    check(
      "Sportmonks requests later league pages",
      requestUrls.some((url) => url.includes("per_page=50&page=2")) && competitions.requestsUsed === 2,
    );

    requestUrls.length = 0;
    const teams = await sportmonks.getTeams("sm:271:27897");
    check(
        "Sportmonks teams use the supported season endpoint",
        requestUrls[0]?.includes("/teams/seasons/27897") === true && !requestUrls[0]?.includes("include=teams"),
    );
    check("Sportmonks team IDs map from the season response", teams.data[0]?.id === "sm-team:445");

    requestUrls.length = 0;
    const history = await sportmonks.getResults(new Date("2025-01-01T00:00:00Z"), new Date("2026-01-01T00:00:00Z"));
    const ranges = requestUrls.map((url) => {
      const match = url.match(/\/fixtures\/between\/(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})/);
      return match ? [Date.parse(`${match[1]}T00:00:00Z`), Date.parse(`${match[2]}T00:00:00Z`)] : null;
    });
    check("365-day history is split into requests of at most 100 days", ranges.length === 4 && ranges.every(
      (range) => range !== null && (range[1] - range[0]) / 86_400_000 < 100,
    ));
    check("history request count reflects provider calls", history.requestsUsed === requestUrls.length);
  } finally {
    globalThis.fetch = originalFetch;
  }

  console.log(`\n${passed}/${passed + failed} provider checks passed`);
  if (failed > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
