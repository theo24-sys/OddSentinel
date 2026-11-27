/**
 * The failover executor.
 *
 * Providers are registered with a priority, an independent credential and an independent quota.
 * A request walks the chain in priority order:
 *
 *   1. skip providers whose minute/day budget is spent or that are cooling down;
 *   2. call the first healthy provider;
 *   3. on a rate limit, quota, auth, timeout, outage or malformed response, record it and try the
 *      next provider instead of returning an error to the page;
 *   4. only when every provider is exhausted does the caller see a failure (and the app can fall
 *      back to the simulated dataset, clearly labelled).
 *
 * Each result carries the attempt log, so a page can always say which API actually served it.
 */

import { ProviderChainExhausted, ProviderFailure } from "./errors";
import {
  countFailover,
  getRuntime,
  isAvailable,
  recordFailure,
  registerProvider,
  type ProviderCapability,
  type ProviderMeta,
} from "./limits";
import type { ProviderAttempt, ProviderResult } from "./types";

export interface ChainEntry<TClient> {
  meta: ProviderMeta;
  client: TClient;
  /** Size of this provider's credential pool; a limited key rotates to the next one. */
  keyCount?: number;
}

export interface ChainRequest<TClient, TData> {
  capability: ProviderCapability;
  operation: string;
  entries: ChainEntry<TClient>[];
  task: (client: TClient, meta: ProviderMeta) => Promise<ProviderResult<TData>>;
}

function skipReason(providerId: string): string {
  const runtime = getRuntime(providerId);
  if (!runtime) return "not registered";
  if (runtime.cooldownUntil > Date.now()) {
    return `cooling down (${Math.ceil((runtime.cooldownUntil - Date.now()) / 1000)}s left, last failure ${runtime.lastFailureKind ?? "unknown"})`;
  }
  return "request budget exhausted for this window";
}

export async function runProviderChain<TClient, TData>({
  capability,
  operation,
  entries,
  task,
}: ChainRequest<TClient, TData>): Promise<ProviderResult<TData>> {
  const attempts: ProviderAttempt[] = [];
  const failures: ProviderFailure[] = [];

  const ordered = [...entries].sort((left, right) => left.meta.priority - right.meta.priority);
  for (const entry of ordered) registerProvider(entry.meta, entry.keyCount ?? 1);

  for (const entry of ordered) {
    if (!isAvailable(entry.meta.id)) {
      attempts.push({
        providerId: entry.meta.id,
        providerName: entry.meta.name,
        outcome: "skipped",
        durationMs: 0,
        detail: skipReason(entry.meta.id),
      });
      continue;
    }

    const keyCount = Math.max(1, entry.keyCount ?? 1);
    let keyAttempts = 0;

    // Try this provider, rotating through its keys when one is rate limited or out of quota,
    // before falling through to the next provider in the chain.
    for (;;) {
      const started = Date.now();
      try {
        const result = await task(entry.client, entry.meta);
        attempts.push({
          providerId: entry.meta.id,
          providerName: entry.meta.name,
          outcome: "success",
          durationMs: Date.now() - started,
        });
        const failedBefore = attempts.some((attempt) => attempt.outcome === "failed");
        if (failedBefore) countFailover(entry.meta.id);
        return {
          ...result,
          source: entry.meta.id,
          attempts,
          degraded: failedBefore,
        };
      } catch (caught) {
        const failure =
          caught instanceof ProviderFailure
            ? caught
            : new ProviderFailure({
                providerId: entry.meta.id,
                operation,
                kind: "invalid_response",
                detail: (caught as Error).message,
              });
        failures.push(failure);
        // Recorded here, not in the HTTP client, so one attempt increments counters once.
        const rotated = recordFailure(entry.meta.id, failure);
        const runtime = getRuntime(entry.meta.id);
        attempts.push({
          providerId: entry.meta.id,
          providerName: entry.meta.name,
          outcome: "failed",
          durationMs: Date.now() - started,
          failureKind: failure.kind,
          detail: rotated && runtime
            ? `${failure.message} — rotated to key ${runtime.activeKey + 1}/${runtime.keyCount}`
            : failure.message,
        });
        keyAttempts += 1;
        if (rotated && keyAttempts < keyCount && isAvailable(entry.meta.id)) continue;
        break;
      }
    }
  }

  throw new ProviderChainExhausted(capability, operation, failures);
}
