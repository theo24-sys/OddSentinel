import Link from "next/link";
import type { RecommendationView } from "@/lib/data/store";
import { formatKickoff, odds, pct, signedPct } from "@/lib/format";
import { StatusBadge } from "@/components/ui";
import { Icon } from "@/components/icons";

export function PredictionCard({ row }: { row: RecommendationView }) {
  return (
    <article className="rounded-2xl border border-ink-100 bg-surface p-4 shadow-lg shadow-black/10 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-medium text-ink-500">{row.competitionName}</p>
          <Link href={`/match/${row.fixtureId}`} className="mt-1 block text-sm font-semibold text-ink-900 hover:text-accent-600">
            {row.homeTeam} <span className="font-normal text-ink-500">vs</span> {row.awayTeam}
          </Link>
          <p className="mt-1 text-[11px] tabular-nums text-ink-500">{formatKickoff(row.kickoffAt)}</p>
        </div>
        <StatusBadge status={row.status} />
      </div>

      <div className="mt-4 rounded-xl bg-ink-50 px-3.5 py-3">
        <p className="text-[10px] uppercase tracking-[0.12em] text-ink-500">{row.marketName}</p>
        <p className="mt-1 text-base font-semibold text-ink-900">{row.selectionLabel}</p>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: "Probability", value: pct(row.probability) },
          { label: "Fair odds", value: odds(row.fairOdds) },
          { label: "Available odds", value: odds(row.observedOdds), note: row.bookmaker },
          { label: "Expected value", value: signedPct(row.expectedValue) },
        ].map((metric) => (
          <div key={metric.label} className="rounded-xl border border-ink-100 px-3 py-2.5">
            <p className="text-[10px] leading-snug text-ink-500">{metric.label}</p>
            <p className="mt-1 text-sm font-semibold tabular-nums text-ink-900">{metric.value}</p>
            {"note" in metric && metric.note ? <p className="mt-1 truncate text-[9px] text-ink-500">{metric.note}</p> : null}
          </div>
        ))}
      </div>

      <div className="mt-3 flex items-center justify-between gap-3 border-t border-ink-100 pt-3">
        <p className="text-[11px] text-ink-500">
          Confidence <span className="ml-1 font-mono text-ink-800">{pct(row.confidence, 0)}</span>
        </p>
        <p className="text-[11px] text-ink-500">
          Data quality <span className="ml-1 font-mono text-ink-800">{pct(row.dataQuality, 0)}</span>
        </p>
        <Link
          href={`/match/${row.fixtureId}`}
          aria-label={`View ${row.homeTeam} versus ${row.awayTeam}`}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-ink-50 text-accent-600 transition hover:bg-accent-600/10"
        >
          <Icon name="arrow" className="h-4 w-4" />
        </Link>
      </div>
    </article>
  );
}
