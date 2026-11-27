/**
 * Quota-aware HTTP client for provider APIs.
 *
 * Every outbound call is accounted for before it is sent, every response is read for the
 * provider's own remaining-quota headers, and every failure is classified. That classification
 * is what lets the chain decide "try the next API" instead of "give up".
 */

import { ProviderFailure, classifyStatus } from "./errors";
import { isAvailable, recordAttempt, recordSuccess, getRuntime, type ReportedUsage } from "./limits";

export interface ProviderHttpRequest {
  providerId: string;
  operation: string;
  url: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface ProviderHttpResponse {
  body: unknown;
  status: number;
  latencyMs: number;
  usage: ReportedUsage;
  headers: Headers;
}

const DEFAULT_TIMEOUT_MS = 9_000;

function readNumber(headers: Headers, names: string[]): number | null {
  for (const name of names) {
    const raw = headers.get(name);
    if (!raw) continue;
    const value = Number.parseInt(raw, 10);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function parseRetryAfter(headers: Headers): number | undefined {
  const raw = headers.get("retry-after");
  if (!raw) return undefined;
  const seconds = Number.parseInt(raw, 10);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const timestamp = Date.parse(raw);
  if (Number.isFinite(timestamp)) return Math.max(0, timestamp - Date.now());
  return undefined;
}

/** Reads the limiting headers used by API-Football, football-data.org and The Odds API. */
export function parseUsage(headers: Headers): ReportedUsage {
  return {
    remainingMinute: readNumber(headers, [
      "x-ratelimit-remaining",
      "x-rate-limit-remaining",
      "x-requests-available-minute",
    ]),
    remainingDay: readNumber(headers, [
      "x-ratelimit-requests-remaining",
      "x-requests-remaining",
      "x-requests-available-day",
    ]),
  };
}

export async function providerFetch(request: ProviderHttpRequest): Promise<ProviderHttpResponse> {
  const { providerId, operation } = request;

  if (!isAvailable(providerId)) {
    const runtime = getRuntime(providerId);
    const cooling = runtime ? runtime.cooldownUntil > Date.now() : false;
    throw new ProviderFailure({
      providerId,
      operation,
      kind: cooling ? "rate_limit" : "quota_exhausted",
      detail: cooling
        ? `provider cooling down for another ${Math.ceil(((runtime?.cooldownUntil ?? 0) - Date.now()) / 1000)}s`
        : "request budget exhausted for this window",
    });
  }

  recordAttempt(providerId);

  const controller = new AbortController();
  const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();

  let response: Response;
  try {
    response = await fetch(request.url, {
      method: "GET",
      headers: { accept: "application/json", ...request.headers },
      signal: controller.signal,
      cache: "no-store",
    });
  } catch (caught) {
    const timedOut = controller.signal.aborted;
    // The chain records the failure so each attempt is counted exactly once.
    throw new ProviderFailure({
      providerId,
      operation,
      kind: timedOut ? "timeout" : "network",
      detail: timedOut ? `no response within ${timeoutMs}ms` : (caught as Error).message,
    });
  } finally {
    clearTimeout(timer);
  }

  const latencyMs = Date.now() - started;
  const usage = parseUsage(response.headers);
  const text = await response.text();

  if (!response.ok) {
    throw new ProviderFailure({
      providerId,
      operation,
      kind: classifyStatus(response.status),
      status: response.status,
      retryAfterMs: parseRetryAfter(response.headers),
      detail: text.slice(0, 240).replace(/\s+/g, " "),
    });
  }

  let body: unknown;
  try {
    body = JSON.parse(text) as unknown;
  } catch {
    throw new ProviderFailure({
      providerId,
      operation,
      kind: "invalid_response",
      status: response.status,
      detail: "response body was not JSON",
    });
  }

  recordSuccess(providerId, latencyMs, usage);
  return { body, status: response.status, latencyMs, usage, headers: response.headers };
}
