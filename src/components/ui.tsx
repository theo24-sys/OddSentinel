import type { ReactNode } from "react";
import type { CoverageLevel, RecommendationStatus } from "@/lib/domain/types";
import { COVERAGE_TONE, STATUS_LABEL, STATUS_TONE } from "@/lib/format";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-ink-100 bg-surface shadow-lg shadow-black/10 ${className}`}>
      {children}
    </section>
  );
}

export function CardHead({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink-100 px-4 py-4 sm:px-5">
      <div>
        <h2 className="text-[15px] leading-tight text-ink-900">{title}</h2>
        {hint ? <p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-ink-500">{hint}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function CardBody({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`px-4 py-4 sm:px-5 ${className}`}>{children}</div>;
}

export function Badge({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={`inline-flex min-h-6 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase leading-4 tracking-[0.06em] ${className}`}
    >
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: RecommendationStatus }) {
  return <Badge className={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;
}

export function CoverageBadge({ level }: { level: CoverageLevel }) {
  return <Badge className={COVERAGE_TONE[level]}>Tier {level}</Badge>;
}

export function StatTile({
  label,
  value,
  note,
  accent,
}: {
  label: string;
  value: string;
  note?: string;
  accent?: "default" | "positive" | "caution" | "negative";
}) {
  const tone =
    accent === "positive"
      ? "text-verify-700"
      : accent === "caution"
        ? "text-caution-700"
        : accent === "negative"
          ? "text-alert-700"
          : "text-ink-900";
  const rule =
    accent === "positive"
      ? "border-t-verify-600"
      : accent === "caution"
        ? "border-t-caution-500"
        : accent === "negative"
          ? "border-t-alert-600"
          : "border-t-ink-300";

  return (
    <div className={`rounded-2xl border border-ink-100 border-t-2 bg-surface px-4 py-4 shadow-lg shadow-black/10 ${rule}`}>
      <p className="text-[11px] font-medium text-ink-500">{label}</p>
      <p className={`mt-2 font-sans text-[28px] font-semibold leading-none tracking-tight tabular-nums ${tone}`}>{value}</p>
      {note ? <p className="mt-2 text-[11px] leading-snug text-ink-500">{note}</p> : null}
    </div>
  );
}

export function WarningList({ warnings, title = "Data notes" }: { warnings: string[]; title?: string }) {
  if (warnings.length === 0) return null;
  return (
    <div>
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-500">{title}</p>
      <ul className="mt-2 space-y-1.5">
        {warnings.map((warning) => (
          <li key={warning} className="flex gap-2 text-[11px] leading-relaxed text-ink-700">
            <span aria-hidden className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-caution-500" />
            <span>{warning}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-ink-300 bg-ink-50/50 px-5 py-8 text-center">
      <p className="font-sans text-sm font-semibold text-ink-800">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-[11px] leading-relaxed text-ink-500">{description}</p>
    </div>
  );
}

export function ProbabilityBar({
  home,
  draw,
  away,
  homeLabel,
  awayLabel,
}: {
  home: number;
  draw: number;
  away: number;
  homeLabel: string;
  awayLabel: string;
}) {
  const segments = [
    { value: home, className: "bg-verify-600", label: homeLabel },
    { value: draw, className: "bg-ink-400", label: "Draw" },
    { value: away, className: "bg-accent-600", label: awayLabel },
  ];

  return (
    <div>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-ink-100">
        {segments.map((segment) => (
          <div
            key={segment.label}
            className={segment.className}
            style={{ width: `${Math.max(segment.value, 0) * 100}%` }}
            title={`${segment.label}: ${(segment.value * 100).toFixed(1)}%`}
          />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-[10px] tabular-nums text-ink-600">
        {segments.map((segment) => (
          <span key={segment.label}>{(segment.value * 100).toFixed(0)}%</span>
        ))}
      </div>
    </div>
  );
}

export function FormPills({ results }: { results: ("W" | "D" | "L")[] }) {
  if (results.length === 0) return <span className="text-[11px] text-ink-500">No recent matches</span>;
  return (
    <div className="flex gap-1">
      {results.map((result, index) => (
        <span
          key={`${result}-${index}`}
          className={`flex h-[18px] w-[18px] items-center justify-center rounded-[2px] font-mono text-[9px] font-semibold ${
            result === "W"
              ? "bg-verify-600/15 text-verify-700"
              : result === "D"
                ? "bg-ink-900/[0.07] text-ink-600"
                : "bg-alert-600/15 text-alert-700"
          }`}
        >
          {result}
        </span>
      ))}
    </div>
  );
}

export function ScorelineHeatmap({ matrix }: { matrix: number[][] }) {
  const size = Math.min(7, matrix.length);
  let max = 0;
  for (let h = 0; h < size; h += 1) {
    for (let a = 0; a < size; a += 1) max = Math.max(max, matrix[h][a]);
  }

  return (
    <div className="overflow-x-auto">
      <table className="border-separate border-spacing-[3px] font-mono text-[10px] tabular-nums">
        <thead>
          <tr>
            <th className="px-1 py-1 text-left font-mono text-[9px] uppercase tracking-[0.1em] text-ink-500">
              H \ A
            </th>
            {Array.from({ length: size }, (_, away) => (
              <th key={away} className="px-1 py-1 text-center font-mono text-[9px] text-ink-500">
                {away}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: size }, (_, home) => (
            <tr key={home}>
              <th className="px-1 py-1 text-left font-mono text-[9px] text-ink-500">{home}</th>
              {Array.from({ length: size }, (_, away) => {
                const probability = matrix[home][away];
                const intensity = max > 0 ? probability / max : 0;
                return (
                  <td
                    key={away}
                    className="h-9 w-12 rounded-[2px] text-center align-middle text-ink-900"
                    style={{ backgroundColor: `rgba(0, 200, 255, ${0.04 + intensity * 0.22})` }}
                    title={`${home}-${away}: ${(probability * 100).toFixed(2)}%`}
                  >
                    {(probability * 100).toFixed(1)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[10px] leading-relaxed text-ink-500">
        Scoreline probabilities in percent, home goals down the side and away goals across the top. Mass beyond{" "}
        {size - 1} goals is truncated and renormalised.
      </p>
    </div>
  );
}
