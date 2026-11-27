import { number, signedPct } from "@/lib/format";

/**
 * A recommendation board that contradicts its own backtest should say so. When the walk-forward
 * ROI is not positive the platform stays in shadow mode: selections are published for tracking
 * and audit, never as advice.
 */
export function ShadowModeNotice({
  roi,
  brier,
  evaluatedFixtures,
}: {
  roi: number;
  brier: number;
  evaluatedFixtures: number;
}) {
  if (evaluatedFixtures === 0) {
    return (
      <div className="border-l-2 border-caution-600 bg-caution-500/[0.08] px-4 py-3 text-[11px] leading-relaxed text-ink-700">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-caution-700">No backtest yet</span>{" "}
        Performance is unavailable until real historical fixtures have been settled and ingested.
      </div>
    );
  }
  if (roi > 0) return null;

  return (
    <div className="border-l-2 border-caution-600 bg-caution-500/[0.08] px-4 py-3 text-[11px] leading-relaxed text-ink-700">
      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-caution-700">Shadow mode</span>{" "}
      The chronological backtest on the current data returns{" "}
      <span className="font-mono text-ink-900">{signedPct(roi)}</span> over{" "}
      <span className="font-mono text-ink-900">{evaluatedFixtures}</span> evaluated fixtures (Brier{" "}
      <span className="font-mono text-ink-900">{number(brier, 3)}</span>). The model has not demonstrated an edge, so
      these selections are published for tracking and audit — not as advice.
    </div>
  );
}
