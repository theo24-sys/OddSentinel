/**
 * Typed provider failures.
 *
 * The failover chain needs to tell a gateable failure (rate limit, quota, auth, outage) from a
 * request that simply has no data. That distinction decides whether we try the next API or stop.
 */

export type ProviderFailureKind =
  | "rate_limit"
  | "quota_exhausted"
  | "unauthorized"
  | "not_found"
  | "timeout"
  | "network"
  | "server"
  | "invalid_response"
  | "unsupported"
  | "invalid_request";

export interface ProviderFailureOptions {
  providerId: string;
  operation: string;
  kind: ProviderFailureKind;
  status?: number;
  retryAfterMs?: number;
  detail?: string;
}

export class ProviderFailure extends Error {
  readonly providerId: string;
  readonly operation: string;
  readonly kind: ProviderFailureKind;
  readonly status?: number;
  readonly retryAfterMs?: number;
  readonly detail: string;

  constructor(options: ProviderFailureOptions) {
    super(`[${options.providerId}] ${options.operation}: ${options.kind}${options.detail ? ` — ${options.detail}` : ""}`);
    this.name = "ProviderFailure";
    this.providerId = options.providerId;
    this.operation = options.operation;
    this.kind = options.kind;
    this.status = options.status;
    this.retryAfterMs = options.retryAfterMs;
    this.detail = options.detail ?? "";
  }

  get retryable(): boolean {
    return this.kind === "timeout" || this.kind === "network" || this.kind === "server";
  }
}

export function classifyStatus(status: number): ProviderFailureKind {
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limit";
  if (status === 400 || status === 422) return "invalid_request";
  if (status >= 500) return "server";
  return "invalid_response";
}

/** Raised once every provider in a chain has been tried and failed. */
export class ProviderChainExhausted extends Error {
  readonly capability: string;
  readonly operation: string;
  readonly failures: ProviderFailure[];

  constructor(capability: string, operation: string, failures: ProviderFailure[]) {
    const summary = failures.map((failure) => `${failure.providerId}:${failure.kind}`).join(", ");
    super(`No ${capability} provider could serve ${operation} (${summary || "none configured"})`);
    this.name = "ProviderChainExhausted";
    this.capability = capability;
    this.operation = operation;
    this.failures = failures;
  }
}

/** Raised when no provider for a capability has credentials configured at all. */
export class NoProviderConfigured extends Error {
  readonly capability: string;
  constructor(capability: string) {
    super(`No ${capability} provider is configured (missing credentials).`);
    this.name = "NoProviderConfigured";
    this.capability = capability;
  }
}
