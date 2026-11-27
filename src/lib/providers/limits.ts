/**
 * Per-provider rate-limit ledger.
 *
 * Each API key has its own budget, so quota is tracked per provider rather than per platform.
 * When a provider reports it is exhausted (headers or HTTP 429), we stop calling it for a bounded
 * window instead of spending the next request discovering the same limit again. The chain reads
 * this ledger to decide which API to try next.
 *
 * State lives in module memory (survives hot reload) so it is per-process; a multi-instance
 * deployment should move this ledger to Postgres or Redis, which is the same seam the repository
 * layer already exposes.
 */

import type { ProviderFailure, ProviderFailureKind } from "./errors";

export type ProviderCapability = "football" | "odds";

export interface ProviderLimits {
  /** Calls allowed per rolling minute. */
  perMinute: number;
  /** Calls allowed per rolling UTC day. */
  perDay: number;
  /** Stop before the very last request so a manual check still works. */
  reserve: number;
}

export interface ProviderMeta {
  id: string;
  name: string;
  capability: ProviderCapability;
  priority: number;
  limits: ProviderLimits;
  /** Environment variable names this provider needs; used for setup hints. */
  envKeys: string[];
  docsUrl: string;
}

export interface ProviderRuntime {
  meta: ProviderMeta;
  /** Credentials available for this provider; requests rotate through them when one is limited. */
  keyCount: number;
  activeKey: number;
  rotationsMinute: number;
  rotationsDay: number;
  minuteWindow: number;
  usedMinute: number;
  dayWindow: number;
  usedDay: number;
  headerRemainingMinute: number | null;
  headerRemainingDay: number | null;
  cooldownUntil: number;
  consecutiveFailures: number;
  calls: number;
  successes: number;
  failures: number;
  failovers: number;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastFailureKind: ProviderFailureKind | null;
  lastLatencyMs: number | null;
}

export interface ProviderSnapshot {
  id: string;
  name: string;
  capability: ProviderCapability;
  priority: number;
  limits: ProviderLimits;
  keyCount: number;
  activeKey: number;
  available: boolean;
  state: "healthy" | "throttled" | "cooling" | "exhausted";
  usedMinute: number;
  usedDay: number;
  remainingMinute: number;
  remainingDay: number;
  cooldownSeconds: number;
  calls: number;
  successes: number;
  failures: number;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastFailureKind: ProviderFailureKind | null;
  lastLatencyMs: number | null;
  envKeys: string[];
  docsUrl: string;
}

interface Ledger {
  providers: Map<string, ProviderRuntime>;
}

const globalForLimits = globalThis as unknown as { __oddsintelLimits?: Ledger };

function ledger(): Ledger {
  if (!globalForLimits.__oddsintelLimits) {
    globalForLimits.__oddsintelLimits = { providers: new Map() };
  }
  return globalForLimits.__oddsintelLimits;
}

const MINUTE = 60_000;
const DAY = 86_400_000;

function minuteKey(now: number): number {
  return Math.floor(now / MINUTE);
}

function dayKey(now: number): number {
  return Math.floor(now / DAY);
}

export function registerProvider(meta: ProviderMeta, keyCount = 1): ProviderRuntime {
  const existing = ledger().providers.get(meta.id);
  if (existing) {
    existing.meta = meta;
    existing.keyCount = Math.max(1, keyCount);
    if (existing.activeKey >= existing.keyCount) existing.activeKey = 0;
    return existing;
  }
  const runtime: ProviderRuntime = {
    meta,
    keyCount: Math.max(1, keyCount),
    activeKey: 0,
    rotationsMinute: 0,
    rotationsDay: 0,
    minuteWindow: minuteKey(Date.now()),
    usedMinute: 0,
    dayWindow: dayKey(Date.now()),
    usedDay: 0,
    headerRemainingMinute: null,
    headerRemainingDay: null,
    cooldownUntil: 0,
    consecutiveFailures: 0,
    calls: 0,
    successes: 0,
    failures: 0,
    failovers: 0,
    lastSuccessAt: null,
    lastError: null,
    lastFailureKind: null,
    lastLatencyMs: null,
  };
  ledger().providers.set(meta.id, runtime);
  return runtime;
}

export function getRuntime(providerId: string): ProviderRuntime | undefined {
  return ledger().providers.get(providerId);
}

function refreshWindows(runtime: ProviderRuntime, now: number): void {
  const currentMinute = minuteKey(now);
  if (runtime.minuteWindow !== currentMinute) {
    runtime.minuteWindow = currentMinute;
    runtime.usedMinute = 0;
    runtime.headerRemainingMinute = null;
    runtime.rotationsMinute = 0;
  }
  const currentDay = dayKey(now);
  if (runtime.dayWindow !== currentDay) {
    runtime.dayWindow = currentDay;
    runtime.usedDay = 0;
    runtime.headerRemainingDay = null;
    runtime.rotationsDay = 0;
    // A new UTC day resets a quota cooldown, but not an outage cooldown.
    if (runtime.lastFailureKind === "quota_exhausted") runtime.cooldownUntil = 0;
  }
}

function minuteRemaining(runtime: ProviderRuntime): number {
  const header = runtime.headerRemainingMinute;
  const local = runtime.meta.limits.perMinute - runtime.usedMinute;
  return header === null ? local : Math.min(local, header);
}

function dayRemaining(runtime: ProviderRuntime): number {
  const header = runtime.headerRemainingDay;
  const local = runtime.meta.limits.perDay - runtime.usedDay;
  return header === null ? local : Math.min(local, header);
}

export function isAvailable(providerId: string, now = Date.now()): boolean {
  const runtime = ledger().providers.get(providerId);
  if (!runtime) return false;
  refreshWindows(runtime, now);
  if (now < runtime.cooldownUntil) return false;
  if (minuteRemaining(runtime) <= runtime.meta.limits.reserve) return false;
  if (dayRemaining(runtime) <= runtime.meta.limits.reserve) return false;
  return true;
}

/** Marks a call against the budget before it is made. Throws nothing; callers use isAvailable. */
export function recordAttempt(providerId: string, now = Date.now()): void {
  const runtime = ledger().providers.get(providerId);
  if (!runtime) return;
  refreshWindows(runtime, now);
  runtime.calls += 1;
  runtime.usedMinute += 1;
  runtime.usedDay += 1;
}

/** The credential the next call should use, following the rotation cursor. */
export function currentKey<T>(providerId: string, pool: readonly T[]): T {
  if (pool.length === 0) throw new Error(`[${providerId}] no credentials configured`);
  const runtime = ledger().providers.get(providerId);
  const index = runtime ? runtime.activeKey % pool.length : 0;
  return pool[index] as T;
}

/**
 * Moves to the next configured key after a rate limit, exhausted quota or rejected key.
 * Returns false when there is no spare credential left in this window, so the caller applies a
 * provider-wide cooldown instead. The budget of rotations is itself capped per minute and per
 * UTC day, which is what stops the chain cycling forever through keys that are all spent.
 */
export function rotateKey(providerId: string, now = Date.now()): boolean {
  const runtime = ledger().providers.get(providerId);
  if (!runtime) return false;
  refreshWindows(runtime, now);
  if (runtime.keyCount <= 1) return false;
  if (runtime.rotationsMinute >= runtime.keyCount) return false;
  if (runtime.rotationsDay >= runtime.keyCount) return false;
  runtime.activeKey = (runtime.activeKey + 1) % runtime.keyCount;
  runtime.rotationsMinute += 1;
  runtime.rotationsDay += 1;
  // A fresh key brings its own budget, so the provider is immediately usable again.
  runtime.usedMinute = 0;
  runtime.usedDay = 0;
  runtime.headerRemainingMinute = null;
  runtime.headerRemainingDay = null;
  runtime.cooldownUntil = 0;
  runtime.consecutiveFailures = 0;
  return true;
}

export interface ReportedUsage {
  remainingMinute?: number | null;
  remainingDay?: number | null;
}

export function recordSuccess(providerId: string, latencyMs: number, usage: ReportedUsage = {}): void {
  const runtime = ledger().providers.get(providerId);
  if (!runtime) return;
  runtime.successes += 1;
  runtime.consecutiveFailures = 0;
  runtime.lastSuccessAt = new Date().toISOString();
  runtime.lastLatencyMs = latencyMs;
  if (typeof usage.remainingMinute === "number" && Number.isFinite(usage.remainingMinute)) {
    runtime.headerRemainingMinute = Math.max(0, usage.remainingMinute);
  }
  if (typeof usage.remainingDay === "number" && Number.isFinite(usage.remainingDay)) {
    runtime.headerRemainingDay = Math.max(0, usage.remainingDay);
  }
}

function cooldownFor(failure: ProviderFailure, runtime: ProviderRuntime, now: number): number {
  switch (failure.kind) {
    case "rate_limit":
      // Respect Retry-After when the provider sends it, otherwise wait out a minute window.
      return Math.min(failure.retryAfterMs ?? MINUTE, 15 * MINUTE);
    case "quota_exhausted": {
      const endOfDay = (dayKey(now) + 1) * DAY;
      return Math.max(5 * MINUTE, endOfDay - now);
    }
    case "unauthorized":
      // Rotating the key is a human action; do not hammer the endpoint meanwhile.
      return 30 * MINUTE;
    case "server":
    case "network":
    case "timeout": {
      // consecutiveFailures was already incremented by recordFailure.
      const attempts = runtime.consecutiveFailures;
      if (attempts >= 3) return 10 * MINUTE; // circuit open
      return Math.min(30_000 * 2 ** (attempts - 1), 5 * MINUTE);
    }
    case "invalid_response":
      return 2 * MINUTE;
    default:
      return 0;
  }
}

/** Returns true when the failure was absorbed by switching to another key. */
export function recordFailure(providerId: string, failure: ProviderFailure, now = Date.now()): boolean {
  const runtime = ledger().providers.get(providerId);
  if (!runtime) return false;
  runtime.failures += 1;
  runtime.consecutiveFailures += 1;
  runtime.lastFailureKind = failure.kind;
  runtime.lastError = failure.message;
  // Limits and rejected keys belong to the credential, not the integration: try another key
  // before parking the whole provider.
  if (failure.kind === "rate_limit" || failure.kind === "quota_exhausted" || failure.kind === "unauthorized") {
    if (rotateKey(providerId, now)) return true;
  }
  const cooldown = cooldownFor(failure, runtime, now);
  if (cooldown > 0) runtime.cooldownUntil = Math.max(runtime.cooldownUntil, now + cooldown);
  return false;
}

export function countFailover(providerId: string): void {
  const runtime = ledger().providers.get(providerId);
  if (runtime) runtime.failovers += 1;
}

export function snapshotProviders(): ProviderSnapshot[] {
  const now = Date.now();
  return [...ledger().providers.values()]
    .map((runtime) => {
      refreshWindows(runtime, now);
      const remainingMinute = minuteRemaining(runtime);
      const remainingDay = dayRemaining(runtime);
      const cooling = now < runtime.cooldownUntil;
      const exhausted = remainingDay <= runtime.meta.limits.reserve;
      const throttled = remainingMinute <= runtime.meta.limits.reserve;
      return {
        id: runtime.meta.id,
        name: runtime.meta.name,
        capability: runtime.meta.capability,
        priority: runtime.meta.priority,
        limits: runtime.meta.limits,
        keyCount: runtime.keyCount,
        activeKey: runtime.activeKey,
        available: !cooling && !exhausted && !throttled,
        state: (cooling ? "cooling" : exhausted ? "exhausted" : throttled ? "throttled" : "healthy") as
          | "healthy"
          | "throttled"
          | "cooling"
          | "exhausted",
        usedMinute: runtime.usedMinute,
        usedDay: runtime.usedDay,
        remainingMinute: Math.max(0, remainingMinute),
        remainingDay: Math.max(0, remainingDay),
        cooldownSeconds: cooling ? Math.ceil((runtime.cooldownUntil - now) / 1000) : 0,
        calls: runtime.calls,
        successes: runtime.successes,
        failures: runtime.failures,
        lastSuccessAt: runtime.lastSuccessAt,
        lastError: runtime.lastError,
        lastFailureKind: runtime.lastFailureKind,
        lastLatencyMs: runtime.lastLatencyMs,
        envKeys: runtime.meta.envKeys,
        docsUrl: runtime.meta.docsUrl,
      };
    })
    .sort((left, right) => left.priority - right.priority);
}

/** Test and operator hook: clear cooldowns and counters for one provider. */
export function resetProvider(providerId: string): void {
  const runtime = ledger().providers.get(providerId);
  if (!runtime) return;
  runtime.usedMinute = 0;
  runtime.usedDay = 0;
  runtime.headerRemainingMinute = null;
  runtime.headerRemainingDay = null;
  runtime.cooldownUntil = 0;
  runtime.consecutiveFailures = 0;
  runtime.lastFailureKind = null;
  runtime.lastError = null;
}
