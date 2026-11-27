"use client";

import { useState } from "react";
import type { MatchAnalysis } from "@/lib/groq/analysis";
import { Card, CardBody, CardHead, StatusBadge } from "./ui";
import { odds, pct } from "@/lib/format";

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: MatchAnalysis };

export function AnalysisPanel({ fixtureId }: { fixtureId: string }) {
  const [state, setState] = useState<State>({ status: "idle" });

  async function run() {
    setState({ status: "loading" });
    try {
      const response = await fetch(`/api/analysis/match/${fixtureId}`, { method: "POST" });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setState({ status: "error", message: body.error ?? `Request failed (${response.status}).` });
        return;
      }
      const data = (await response.json()) as MatchAnalysis;
      setState({ status: "ready", data });
    } catch (error) {
      setState({ status: "error", message: (error as Error).message });
    }
  }

  return (
    <Card>
      <CardHead
        title="Analysis report"
        hint="Groq interprets the verified model output. Every recommendation it returns is re-checked against the stored prediction before it is shown."
        action={
          <button
            type="button"
            onClick={run}
            disabled={state.status === "loading"}
            className="min-h-11 rounded-xl border border-verify-600/40 bg-verify-600/10 px-3 text-xs font-medium text-verify-700 transition-colors hover:bg-verify-600/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {state.status === "loading" ? "Generating…" : "Generate report"}
          </button>
        }
      />
      <CardBody className="space-y-4">
        {state.status === "idle" ? (
          <p className="text-xs leading-relaxed text-ink-500">
            No report generated yet. The model probabilities above are already final; the report only explains them.
          </p>
        ) : null}

        {state.status === "loading" ? (
          <p className="text-xs text-ink-700">Requesting interpretation…</p>
        ) : null}

        {state.status === "error" ? (
          <div className="rounded-lg border border-alert-500/30 bg-alert-500/10 px-3 py-2 text-xs text-alert-700">
            {state.message}
          </div>
        ) : null}

        {state.status === "ready" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-500">
              <span className="rounded-full border border-ink-900/15 px-2 py-0.5 font-mono uppercase tracking-wide">
                {state.data.source === "groq" ? "groq" : "template"}
              </span>
              {state.data.model ? <span className="font-mono">{state.data.model}</span> : null}
              {state.data.latencyMs !== null ? <span>{state.data.latencyMs} ms</span> : null}
              <span>{state.data.note}</span>
            </div>

            <p className="text-sm leading-relaxed text-ink-700">{state.data.summary}</p>

            {state.data.recommendedMarkets.length > 0 ? (
              <div className="space-y-2">
                {state.data.recommendedMarkets.map((market) => (
                  <div
                    key={`${market.market}-${market.selection}-${market.line ?? "na"}`}
                    className="rounded-md border border-ink-900/12 bg-ink-50 px-4 py-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-ink-900">{market.label}</p>
                      <div className="flex items-center gap-2 font-mono text-[11px] text-ink-500">
                        <span>{market.marketName}</span>
                        <span>{pct(market.probability)}</span>
                        <span>@ {odds(market.observedOdds)}</span>
                        <StatusBadge status={market.status} />
                      </div>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-ink-700">{market.reasoning}</p>
                    {market.riskFactors.length > 0 ? (
                      <ul className="mt-2 space-y-1">
                        {market.riskFactors.map((risk) => (
                          <li key={risk} className="text-[11px] leading-relaxed text-ink-500">
                            · {risk}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-ink-500">No selection cleared verification, so none is published.</p>
            )}

            {state.data.rejectedRecommendations.length > 0 ? (
              <div className="rounded-lg border border-caution-500/25 bg-caution-500/[0.07] px-3 py-2">
                <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-caution-700">
                  Rejected by backend verification
                </p>
                <ul className="mt-1 space-y-1">
                  {state.data.rejectedRecommendations.map((rejection, index) => (
                    <li key={`${rejection.market}-${rejection.selection}-${index}`} className="text-[11px] text-ink-700">
                      {rejection.market} / {rejection.selection}: {rejection.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {state.data.avoidMarkets.length > 0 ? (
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-ink-500">Avoid</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-700">{state.data.avoidMarkets.join(" · ")}</p>
              </div>
            ) : null}

            <p className="text-xs leading-relaxed text-ink-700">{state.data.finalAssessment}</p>
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
