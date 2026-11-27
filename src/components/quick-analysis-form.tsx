"use client";

import { useState } from "react";
import Link from "next/link";
import { odds, pct, signedPct } from "@/lib/format";

interface Highlight {
  selectionLabel: string;
  marketName: string;
  probability: number;
  observedOdds: number | null;
  expectedValue: number | null;
  status: string;
}

interface MatchRow {
  raw: string;
  home: string;
  away: string;
  status: "matched" | "ambiguous" | "unmatched";
  notes: string[];
  match: { fixtureId: string; label: string; competitionName: string; kickoffAt: string } | null;
  candidates: { fixtureId: string; label: string; competitionName: string; score: number }[];
  model: {
    expected_goals: { home: number; away: number };
    probability_1x2: { home: number; draw: number; away: number };
    data_quality: number;
    confidence: number;
  } | null;
  highlights: Highlight[];
}

interface ImportResponse {
  parsed_count: number;
  unresolved_lines: string[];
  warnings: string[];
  matches: MatchRow[];
}

const EXAMPLE = `Arsenal vs Chelsea
[La Liga] Real Madrid vs Sevilla
Gor Mahia vs Tusker 15:00`;

const STATUS_TONE: Record<MatchRow["status"], string> = {
  matched: "border-verify-600/30 bg-verify-600/10 text-verify-700",
  ambiguous: "border-caution-500/30 bg-caution-500/10 text-caution-700",
  unmatched: "border-alert-500/30 bg-alert-500/10 text-alert-600",
};

export function QuickAnalysisForm() {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResponse | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch("/api/imports/text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const body = (await response.json()) as ImportResponse & { error?: string; issues?: string[] };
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

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-ink-900/12 bg-surface">
        <div className="border-b border-ink-900/10 px-5 py-4">
          <h2 className="text-sm font-semibold tracking-tight">Quick match analysis</h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-500">
            Paste today&apos;s fixtures or coupon lines. One fixture per line, using{" "}
            <span className="font-mono text-ink-700">Home vs Away</span>. Competition in brackets and a kickoff time are
            optional.
          </p>
        </div>
        <div className="space-y-3 px-5 py-4">
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={8}
            spellCheck={false}
            placeholder={EXAMPLE}
            className="w-full resize-y rounded-md border border-ink-900/15 bg-surface px-3 py-2.5 font-mono text-xs leading-relaxed text-ink-900 outline-none placeholder:text-ink-500/70 focus:border-verify-600/40"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={submit}
              disabled={busy || text.trim().length === 0}
              className="rounded-lg border border-verify-600/40 bg-verify-600/10 px-3.5 py-2 text-xs font-medium text-verify-700 transition-colors hover:bg-verify-600/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? "Analysing…" : "Resolve and analyse"}
            </button>
            <button
              type="button"
              onClick={() => setText(EXAMPLE)}
              className="rounded-lg border border-ink-900/15 px-3 py-2 text-xs text-ink-700 hover:bg-ink-900/[0.05]"
            >
              Load example
            </button>
            <span className="text-[11px] text-ink-500">
              Every supported market is analysed; only priced selections can be called value.
            </span>
          </div>
          {error ? (
            <p className="rounded-lg border border-alert-500/30 bg-alert-500/10 px-3 py-2 text-xs text-alert-700">{error}</p>
          ) : null}
        </div>
      </div>

      {result ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-500">
            <span>{result.parsed_count} fixture line(s) parsed</span>
            {result.unresolved_lines.length > 0 ? (
              <span className="text-caution-700">{result.unresolved_lines.length} line(s) could not be read</span>
            ) : null}
            {result.warnings.map((warning) => (
              <span key={warning} className="text-caution-700">
                {warning}
              </span>
            ))}
          </div>

          {result.unresolved_lines.length > 0 ? (
            <div className="rounded-md border border-caution-500/20 bg-caution-500/[0.05] px-4 py-3 text-[11px] text-caution-700/80">
              <p className="font-medium text-caution-700">Unreadable lines</p>
              <ul className="mt-1 space-y-0.5 font-mono">
                {result.unresolved_lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {result.matches.map((row, index) => (
            <div
              key={`${row.raw}-${index}`}
              className="rounded-lg border border-ink-900/12 bg-surface px-5 py-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-ink-900">
                    {row.match ? row.match.label : `${row.home} vs ${row.away}`}
                  </p>
                  <p className="text-[11px] text-ink-500">
                    {row.match ? `${row.match.competitionName} · kickoff ${new Date(row.match.kickoffAt).toISOString()}` : row.raw}
                  </p>
                </div>
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${STATUS_TONE[row.status]}`}>
                  {row.status}
                </span>
              </div>

              {row.notes.length > 0 ? (
                <ul className="mt-2 space-y-0.5">
                  {row.notes.map((note) => (
                    <li key={note} className="text-[11px] leading-relaxed text-caution-700/90">
                      · {note}
                    </li>
                  ))}
                </ul>
              ) : null}

              {row.status === "ambiguous" ? (
                <ul className="mt-2 space-y-0.5 font-mono text-[11px] text-ink-600">
                  {row.candidates.map((candidate) => (
                    <li key={candidate.fixtureId}>
                      {candidate.label} · {candidate.competitionName} · score {candidate.score.toFixed(2)}
                    </li>
                  ))}
                </ul>
              ) : null}

              {row.model ? (
                <div className="mt-3 space-y-3">
                  <div className="flex flex-wrap gap-4 font-mono text-[11px] text-ink-600">
                    <span>
                      1X2 {pct(row.model.probability_1x2.home, 0)} / {pct(row.model.probability_1x2.draw, 0)} /{" "}
                      {pct(row.model.probability_1x2.away, 0)}
                    </span>
                    <span>
                      xG {row.model.expected_goals.home.toFixed(2)} – {row.model.expected_goals.away.toFixed(2)}
                    </span>
                    <span>data {pct(row.model.data_quality, 0)}</span>
                    <span>confidence {pct(row.model.confidence, 0)}</span>
                  </div>

                  {row.highlights.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[520px] text-left text-xs">
                        <thead className="text-[10px] uppercase tracking-[0.12em] text-ink-500">
                          <tr className="border-b border-ink-900/10">
                            <th className="py-1.5 pr-3 font-medium">Selection</th>
                            <th className="px-3 py-1.5 text-right font-medium">Model</th>
                            <th className="px-3 py-1.5 text-right font-medium">Price</th>
                            <th className="px-3 py-1.5 text-right font-medium">EV</th>
                          </tr>
                        </thead>
                        <tbody>
                          {row.highlights.map((highlight) => (
                            <tr
                              key={`${highlight.marketName}-${highlight.selectionLabel}`}
                              className="border-b border-ink-900/[0.08] last:border-0"
                            >
                              <td className="py-1.5 pr-3 text-ink-800">
                                {highlight.selectionLabel}
                                <span className="text-[10px] text-ink-500"> · {highlight.marketName}</span>
                              </td>
                              <td className="px-3 py-1.5 text-right font-mono tabular-nums text-ink-700">
                                {pct(highlight.probability)}
                              </td>
                              <td className="px-3 py-1.5 text-right font-mono tabular-nums text-ink-900">
                                {odds(highlight.observedOdds)}
                              </td>
                              <td
                                className={`px-3 py-1.5 text-right font-mono tabular-nums ${
                                  (highlight.expectedValue ?? 0) > 0 ? "text-verify-700" : "text-alert-600"
                                }`}
                              >
                                {signedPct(highlight.expectedValue)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-[11px] text-ink-500">
                      No priced selection was flagged. The model probability is available in the match centre.
                    </p>
                  )}

                  {row.match ? (
                    <Link
                      href={`/match/${row.match.fixtureId}`}
                      className="inline-block text-[11px] text-verify-700 hover:text-verify-700"
                    >
                      Open match centre →
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
