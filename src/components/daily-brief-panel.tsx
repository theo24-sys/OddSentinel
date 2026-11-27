"use client";

import { useState } from "react";
import type { DailyBrief } from "@/lib/groq/analysis";
import { signedPct } from "@/lib/format";

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: DailyBrief };

export function DailyBriefPanel() {
  const [state, setState] = useState<State>({ status: "idle" });

  async function run() {
    setState({ status: "loading" });
    try {
      const response = await fetch("/api/analysis/daily", { method: "POST" });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setState({ status: "error", message: body.error ?? `Request failed (${response.status}).` });
        return;
      }
      setState({ status: "ready", data: (await response.json()) as DailyBrief });
    } catch (error) {
      setState({ status: "error", message: (error as Error).message });
    }
  }

  return (
    <div className="rounded-lg border border-ink-900/12 bg-surface">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink-900/10 px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Daily brief</h2>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-ink-500">
            Ranks the verified opportunities, names what was excluded and explains why. It never forces a minimum
            number of selections.
          </p>
        </div>
        <button
          type="button"
          onClick={run}
          disabled={state.status === "loading"}
          className="rounded-lg border border-ink-900/20 px-3 py-1.5 text-xs font-medium text-ink-800 transition-colors hover:bg-ink-900/[0.06] disabled:opacity-50"
        >
          {state.status === "loading" ? "Ranking…" : "Generate brief"}
        </button>
      </div>

      <div className="px-5 py-4">
        {state.status === "idle" ? (
          <p className="text-xs text-ink-500">
            Opportunities are already ranked on the board below. The brief adds interpretation, not new selections.
          </p>
        ) : null}

        {state.status === "loading" ? <p className="text-xs text-ink-700">Reading the opportunity board…</p> : null}

        {state.status === "error" ? (
          <p className="rounded-lg border border-alert-500/30 bg-alert-500/10 px-3 py-2 text-xs text-alert-700">
            {state.message}
          </p>
        ) : null}

        {state.status === "ready" ? (
          <div className="space-y-4">
            <p className="text-[11px] text-ink-500">
              <span className="font-mono uppercase">{state.data.source}</span>
              {state.data.model ? ` · ${state.data.model}` : ""} · {state.data.note}
            </p>

            {state.data.ranked.length > 0 ? (
              <ol className="space-y-2">
                {state.data.ranked.map((row, index) => (
                  <li key={`${row.fixture}-${row.selection}-${index}`} className="rounded-md bg-ink-50 px-4 py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-sm font-medium text-ink-900">
                        {index + 1}. {row.fixture}
                      </p>
                      <p className="font-mono text-[11px] text-ink-500">
                        {row.market} · {row.selection} · @ {row.odds?.toFixed(2) ?? "—"} · EV{" "}
                        {signedPct(row.expectedValue)}
                      </p>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-ink-700">{row.rationale}</p>
                    {row.risks.length > 0 ? (
                      <p className="mt-1 text-[11px] leading-relaxed text-ink-500">Risks: {row.risks.join(" · ")}</p>
                    ) : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-xs text-ink-700">
                No opportunity cleared the thresholds. An empty brief is a valid outcome.
              </p>
            )}

            <div className="grid gap-3 sm:grid-cols-3">
              {[
                { title: "Potential", rows: state.data.potential },
                { title: "Avoid", rows: state.data.avoid },
                { title: "Insufficient data", rows: state.data.insufficientData },
              ].map((group) => (
                <div key={group.title} className="rounded-md border border-ink-900/10 px-3 py-2">
                  <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-ink-500">{group.title}</p>
                  {group.rows.length === 0 ? (
                    <p className="mt-1 text-[11px] text-ink-500">None</p>
                  ) : (
                    <ul className="mt-1 space-y-0.5">
                      {group.rows.map((row) => (
                        <li key={row} className="text-[11px] leading-snug text-ink-700">
                          {row}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>

            <p className="text-sm leading-relaxed text-ink-700">{state.data.overallReport}</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
