import Link from "next/link";
import type { FixtureView } from "@/lib/data/store";
import { formatKickoff, number, odds, pct, signedPct } from "@/lib/format";
import { FormPills, ProbabilityBar } from "@/components/ui";
import { Icon } from "@/components/icons";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

export function FixtureCard({ view }: { view: FixtureView }) {
  const prediction = view.prediction;
  const priced = prediction?.markets.filter((market) => market.observedOdds !== null) ?? [];
  const featured = priced.reduce<(typeof priced)[number] | null>(
    (best, market) =>
      !best || (market.expectedValue ?? Number.NEGATIVE_INFINITY) > (best.expectedValue ?? Number.NEGATIVE_INFINITY)
        ? market
        : best,
    null,
  );

  return (
    <article className="rounded-2xl border border-ink-100 bg-surface p-4 shadow-lg shadow-black/10 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 truncate text-xs font-medium text-ink-700">{view.competition.name}</p>
        <p className="shrink-0 text-[11px] tabular-nums text-ink-500">{formatKickoff(view.fixture.kickoffAt)}</p>
      </div>

      <Link
        className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-xl py-1 focus-visible:outline-offset-4"
        href={`/match/${view.fixture.id}`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-ink-50 text-xs font-bold text-accent-600">
            {initials(view.homeTeam.name)}
          </span>
          <span className="truncate text-sm font-semibold text-ink-900">{view.homeTeam.name}</span>
        </span>
        <span className="text-[10px] font-medium uppercase tracking-wide text-ink-500">vs</span>
        <span className="flex min-w-0 items-center justify-end gap-2.5">
          <span className="truncate text-right text-sm font-semibold text-ink-900">{view.awayTeam.name}</span>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-ink-50 text-xs font-bold text-verify-700">
            {initials(view.awayTeam.name)}
          </span>
        </span>
      </Link>

      {prediction ? (
        <>
          <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-ink-50 px-3 py-3 text-center">
            {[
              { label: "Home", value: prediction.outcomes.home },
              { label: "Draw", value: prediction.outcomes.draw },
              { label: "Away", value: prediction.outcomes.away },
            ].map((outcome) => (
              <div key={outcome.label}>
                <p className="text-lg font-semibold tabular-nums text-ink-900">{pct(outcome.value, 0)}</p>
                <p className="mt-0.5 text-[10px] text-ink-500">{outcome.label}</p>
              </div>
            ))}
          </div>
          <div className="mt-3">
            <ProbabilityBar
              home={prediction.outcomes.home}
              draw={prediction.outcomes.draw}
              away={prediction.outcomes.away}
              homeLabel={view.homeTeam.name}
              awayLabel={view.awayTeam.name}
            />
          </div>
          <div className="mt-3 flex items-center justify-between rounded-xl border border-ink-100 px-3 py-2.5">
            <span className="text-[11px] text-ink-500">Data quality</span>
            <span className="font-mono text-xs font-semibold tabular-nums text-ink-800">{pct(prediction.dataQuality, 0)}</span>
          </div>
        </>
      ) : (
        <div className="mt-4 rounded-xl border border-caution-500/20 bg-caution-500/[0.06] px-3 py-3">
          <p className="text-xs font-semibold text-caution-700">Model output unavailable</p>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-600">
            Not enough verified historical data to calculate probabilities for this competition.
          </p>
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-ink-100 px-3 py-2.5">
          <p className="text-[10px] text-ink-500">Featured model signal</p>
          {featured ? (
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <p className="truncate text-xs font-medium text-ink-800">{featured.selectionLabel}</p>
              <p className="shrink-0 font-mono text-sm font-semibold tabular-nums text-ink-900">{odds(featured.observedOdds)}</p>
            </div>
          ) : (
            <p className="mt-1 text-xs text-ink-500">No verified odds</p>
          )}
        </div>
        <div className="rounded-xl border border-ink-100 px-3 py-2.5">
          <p className="text-[10px] text-ink-500">Expected value</p>
          <p className={`mt-1 font-mono text-sm font-semibold tabular-nums ${featured?.expectedValue && featured.expectedValue > 0 ? "text-verify-700" : "text-ink-700"}`}>
            {featured ? signedPct(featured.expectedValue) : "—"}
          </p>
        </div>
      </div>

      {prediction ? (
        <details className="group mt-3 rounded-xl bg-ink-50/70">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-xs text-ink-700 [&::-webkit-details-marker]:hidden">
            <span>Form & model details</span>
            <Icon name="chevron" className="h-4 w-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className="space-y-3 border-t border-ink-100 px-3 py-3">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="truncate text-ink-500">{view.homeTeam.name}</span>
              <FormPills results={prediction.form.home.results.slice(0, 5).map((entry) => entry.result)} />
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="truncate text-ink-500">{view.awayTeam.name}</span>
              <FormPills results={prediction.form.away.results.slice(0, 5).map((entry) => entry.result)} />
            </div>
            <div className="flex items-center justify-between border-t border-ink-100 pt-2 text-[11px]">
              <span className="text-ink-500">Expected goals</span>
              <span className="font-mono tabular-nums text-ink-800">
                {number(prediction.expectedGoals.home)} – {number(prediction.expectedGoals.away)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-ink-500">Data quality</span>
              <span className="font-mono tabular-nums text-ink-800">{pct(prediction.dataQuality, 0)}</span>
            </div>
          </div>
        </details>
      ) : null}

      <Link
        className="mt-3 flex min-h-11 items-center justify-between rounded-xl bg-ink-50 px-3 text-xs font-semibold text-accent-600 transition hover:bg-accent-600/10"
        href={`/match/${view.fixture.id}`}
      >
        <span>Open match centre</span>
        <Icon name="arrow" className="h-4 w-4" />
      </Link>
    </article>
  );
}
