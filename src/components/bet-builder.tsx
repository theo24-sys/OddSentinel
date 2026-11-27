"use client";

import { useMemo, useState } from "react";
import { odds, pct, signedPct } from "@/lib/format";

export interface BetBuilderOption {
  key: string;
  fixtureId: string;
  fixture: string;
  competition: string;
  market: string;
  marketName: string;
  selection: string;
  line: number | null;
  label: string;
  odds: number;
  probability: number;
  expectedValue: number | null;
}

interface CouponResponse {
  coupon: {
    legs: {
      fixture: string;
      marketName: string;
      label: string;
      odds: number;
      probability: number;
      expectedValue: number | null;
    }[];
    combinedOdds: number;
    combinedProbability: number | null;
    combinedExpectedValue: number | null;
    warnings: string[];
    missing: unknown[];
  };
  instructions: {
    source: string;
    note: string;
    couponNote: string;
    instructions: {
      fixture: string;
      market: string;
      selection: string;
      minimumOdds: number;
      observedOdds: number | null;
      dataTimestamp: string;
      whyQualified: string;
      riskFactors: string[];
      invalidatingConditions: string[];
    }[];
  };
  note: string;
}

export function BetBuilder({ options }: { options: BetBuilderOption[] }) {
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CouponResponse | null>(null);

  const chosen = useMemo(() => options.filter((option) => selected[option.key]), [options, selected]);
  const grouped = useMemo(() => {
    const map = new Map<string, BetBuilderOption[]>();
    for (const option of options) {
      const list = map.get(option.fixture) ?? [];
      list.push(option);
      map.set(option.fixture, list);
    }
    return [...map.entries()];
  }, [options]);

  function toggle(key: string) {
    setResult(null);
    setSelected((current) => {
      const next = { ...current };
      if (next[key]) delete next[key];
      else if (Object.keys(current).length < 8) next[key] = true;
      return next;
    });
  }

  async function price() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/bet-builder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selections: chosen.map((option) => ({
            fixtureId: option.fixtureId,
            market: option.market,
            selection: option.selection,
            line: option.line,
          })),
        }),
      });
      const body = (await response.json()) as CouponResponse & { error?: string; issues?: string[] };
      if (!response.ok) {
        setError(body.issues?.join(" ") ?? body.error ?? `Request failed (${response.status}).`);
        return;
      }
      setResult(body);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (options.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-ink-900/15 px-5 py-8 text-center text-sm text-ink-600">
        No priced value selections are available to build from right now.
      </div>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <div className="lg:col-span-3">
        <div className="max-h-[560px] space-y-3 overflow-y-auto rounded-lg border border-ink-900/12 bg-surface p-4">
          {grouped.map(([fixture, rows]) => (
            <div key={fixture}>
              <p className="mb-1.5 text-[11px] font-medium text-ink-700">{fixture}</p>
              <div className="space-y-1">
                {rows.map((option) => {
                  const active = Boolean(selected[option.key]);
                  const disabled = !active && Object.keys(selected).length >= 8;
                  return (
                    <label
                      key={option.key}
                      className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2 text-xs transition-colors ${
                        active
                          ? "border-verify-600/40 bg-verify-600/10"
                          : "border-ink-900/10 hover:bg-ink-900/[0.03]"
                      } ${disabled ? "cursor-not-allowed opacity-40" : ""}`}
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={active}
                          disabled={disabled}
                          onChange={() => toggle(option.key)}
                          className="h-3.5 w-3.5 accent-verify-600"
                        />
                        <span>
                          <span className="text-ink-900">{option.label}</span>
                          <span className="ml-2 text-[10px] text-ink-500">{option.marketName}</span>
                        </span>
                      </span>
                      <span className="flex items-center gap-3 font-mono text-[11px] text-ink-600">
                        <span>{pct(option.probability)}</span>
                        <span className="text-ink-900">{odds(option.odds)}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-3 lg:col-span-2">
        <div className="rounded-lg border border-ink-900/12 bg-surface p-4">
          <p className="text-xs font-medium text-ink-800">Coupon ({chosen.length}/8)</p>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-500">
            Only selections the engine classified as value can be added. Combined probability is withheld when two legs
            share a fixture, because those outcomes are correlated.
          </p>
          <button
            type="button"
            onClick={price}
            disabled={busy || chosen.length === 0}
            className="mt-3 min-h-11 w-full rounded-xl border border-verify-600/40 bg-verify-600/10 px-3 text-xs font-medium text-verify-700 transition-colors hover:bg-verify-600/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "Pricing…" : "Price coupon"}
          </button>
          {error ? (
            <p className="mt-2 rounded-lg border border-alert-500/30 bg-alert-500/10 px-3 py-2 text-[11px] text-alert-700">
              {error}
            </p>
          ) : null}
        </div>

        {result ? (
          <div className="space-y-3">
            <div className="rounded-lg border border-ink-900/12 bg-surface p-4">
              <div className="flex items-baseline justify-between">
                <p className="text-xs font-medium text-ink-800">Combined odds</p>
                <p className="font-mono text-lg tabular-nums text-ink-900">{odds(result.coupon.combinedOdds)}</p>
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <p className="text-xs text-ink-500">Combined probability</p>
                <p className="font-mono text-xs tabular-nums text-ink-700">
                  {result.coupon.combinedProbability === null ? "correlated — withheld" : pct(result.coupon.combinedProbability)}
                </p>
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <p className="text-xs text-ink-500">Combined EV</p>
                <p
                  className={`font-mono text-xs tabular-nums ${
                    (result.coupon.combinedExpectedValue ?? 0) > 0 ? "text-verify-700" : "text-ink-700"
                  }`}
                >
                  {result.coupon.combinedExpectedValue === null ? "—" : signedPct(result.coupon.combinedExpectedValue)}
                </p>
              </div>

              <div className="mt-3 space-y-1">
                {result.coupon.legs.map((leg) => (
                  <div key={`${leg.fixture}-${leg.label}`} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate text-ink-700">
                      {leg.label}
                      <span className="text-ink-500"> · {leg.fixture}</span>
                    </span>
                    <span className="shrink-0 font-mono text-ink-900">{odds(leg.odds)}</span>
                  </div>
                ))}
              </div>

              {result.coupon.warnings.length > 0 ? (
                <ul className="mt-3 space-y-1 border-t border-ink-900/10 pt-2">
                  {result.coupon.warnings.map((warning) => (
                    <li key={warning} className="text-[11px] leading-relaxed text-caution-700/90">
                      {warning}
                    </li>
                  ))}
                </ul>
              ) : null}

              <p className="mt-3 text-[11px] leading-relaxed text-ink-500">{result.instructions.couponNote}</p>
            </div>

            <div className="rounded-lg border border-ink-900/12 bg-surface p-4">
              <p className="text-xs font-medium text-ink-800">
                Instructions
                <span className="ml-2 font-mono text-[10px] uppercase text-ink-500">{result.instructions.source}</span>
              </p>
              <div className="mt-2 space-y-3">
                {result.instructions.instructions.map((instruction) => (
                  <div key={`${instruction.fixture}-${instruction.selection}`} className="text-[11px] leading-relaxed">
                    <p className="text-ink-800">
                      {instruction.selection} — {instruction.fixture}
                    </p>
                    <p className="text-ink-500">
                      {instruction.market} · minimum {odds(instruction.minimumOdds)} · observed{" "}
                      {odds(instruction.observedOdds)}
                    </p>
                    <p className="mt-1 text-ink-600">{instruction.whyQualified}</p>
                    <p className="mt-1 text-ink-500">
                      Invalidated if: {instruction.invalidatingConditions.join(" ")}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
