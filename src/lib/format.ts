import type { RecommendationStatus } from "@/lib/domain/types";

export function pct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(digits)}%`;
}

export function signedPct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${(value * 100).toFixed(digits)}%`;
}

export function odds(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  if (value === Number.POSITIVE_INFINITY) return "∞";
  return value.toFixed(2);
}

export function number(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return value.toFixed(digits);
}

export function formatKickoff(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatShortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

export function formatAge(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes)) return "—";
  if (minutes < 0) return "pre-kickoff";
  if (minutes < 60) return `${Math.round(minutes)}m old`;
  const hours = minutes / 60;
  if (hours < 24) return `${hours.toFixed(1)}h old`;
  return `${(hours / 24).toFixed(1)}d old`;
}

export const STATUS_LABEL: Record<RecommendationStatus, string> = {
  STRONG_VALUE: "Strong value",
  POTENTIAL_VALUE: "Potential value",
  NEUTRAL: "Neutral",
  AVOID: "Avoid",
  INSUFFICIENT_DATA: "Insufficient data",
  EXPIRED: "Expired price",
  SUSPENDED: "Suspended",
};

export const STATUS_TONE: Record<RecommendationStatus, string> = {
  STRONG_VALUE: "border-verify-600/40 bg-verify-600/10 text-verify-700",
  POTENTIAL_VALUE: "border-accent-600/40 bg-accent-600/10 text-accent-700",
  NEUTRAL: "border-ink-400/30 bg-ink-400/10 text-ink-600",
  AVOID: "border-alert-500/40 bg-alert-500/10 text-alert-600",
  INSUFFICIENT_DATA: "border-caution-500/40 bg-caution-500/10 text-caution-700",
  EXPIRED: "border-caution-500/40 bg-caution-500/10 text-caution-700",
  SUSPENDED: "border-ink-500/40 bg-ink-500/10 text-ink-700",
};

export const COVERAGE_TONE: Record<"A" | "B" | "C", string> = {
  A: "border-verify-600/30 bg-verify-600/10 text-verify-700",
  B: "border-accent-600/30 bg-accent-600/10 text-accent-700",
  C: "border-caution-500/30 bg-caution-500/10 text-caution-700",
};
