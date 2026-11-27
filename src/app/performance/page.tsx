import { getAggregatePerformance } from "@/lib/data/store";
import { CalibrationChart } from "@/components/calibration-chart";
import { Card, CardBody, CardHead, StatTile } from "@/components/ui";
import { formatShortDate, number, pct, signedPct } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function PerformancePage() {
  const performance = await getAggregatePerformance();
  const { result, overUnder25, btts, modelComparison, calibration, reports } = performance;

  const calibrationError =
    calibration.length === 0
      ? 0
      : calibration
          .filter((bin) => bin.count > 0)
          .reduce((total, bin) => total + Math.abs(bin.meanPredicted - bin.observedRate) * bin.count, 0) /
        Math.max(
          calibration.reduce((total, bin) => total + bin.count, 0),
          1,
        );

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-verify-600/80">Model accountability</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight md:text-3xl">Performance centre</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-500">
          A chronological walk-forward backtest using only stored live results. Each evaluated fixture is predicted
          using earlier matches, so no future data can leak into the fit.
        </p>
      </header>

      <div className="rounded-lg border border-caution-500/20 bg-caution-500/[0.05] px-5 py-4 text-xs leading-relaxed text-caution-700/80">
        <span className="font-semibold text-caution-700">Real-data validation only.</span>{" "}
        {result.evaluated === 0
          ? "No walk-forward evaluations are available yet. Metrics remain unavailable until enough real historical results have been ingested."
          : "These metrics use real stored results, but are not evidence of future profitability. Keep the model in shadow mode and validate it on a sufficiently large live sample."}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="1X2 accuracy" value={result.evaluated > 0 ? pct(result.accuracy, 1) : "—"} note={`${result.evaluated} evaluated fixtures`} />
        <StatTile label="Brier score" value={result.evaluated > 0 ? number(result.brier, 3) : "—"} note="Lower is better · 0.667 is a naive baseline" />
        <StatTile label="Log loss" value={result.evaluated > 0 ? number(result.logLoss, 3) : "—"} note="Penalises confident mistakes" accent="caution" />
        <StatTile
          label="Flat-stake ROI"
          value={result.bets > 0 ? signedPct(result.roi) : "—"}
          accent={result.roi >= 0 ? "positive" : "negative"}
          note={`${result.bets} value bets · ${result.wins} winners`}
        />
      </div>

      <Card>
        <CardHead
          title="Model comparison"
          hint="Both models use the same point-in-time training data and walk-forward fixtures. Lower Brier and log loss are better."
        />
        <CardBody className="p-0">
          <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="text-[10px] uppercase tracking-[0.12em] text-ink-500">
              <tr className="border-b border-ink-900/10">
                <th className="px-5 py-2 font-medium">Model</th>
                <th className="px-3 py-2 text-right font-medium">Evaluated</th>
                <th className="px-3 py-2 text-right font-medium">Accuracy</th>
                <th className="px-3 py-2 text-right font-medium">Brier</th>
                <th className="px-3 py-2 text-right font-medium">Log loss</th>
              </tr>
            </thead>
            <tbody>
              {[
                { label: "Independent Poisson baseline", metrics: modelComparison.independentPoisson },
                { label: "Fitted Dixon–Coles", metrics: modelComparison.dixonColes },
              ].map((row) => (
                <tr key={row.label} className="border-b border-ink-900/[0.08] last:border-0">
                  <td className="px-5 py-2.5 text-ink-800">{row.label}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-600">
                    {row.metrics.evaluated}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-900">
                    {row.metrics.evaluated > 0 ? pct(row.metrics.accuracy, 1) : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-600">
                    {row.metrics.evaluated > 0 ? number(row.metrics.brier, 3) : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-600">
                    {row.metrics.evaluated > 0 ? number(row.metrics.logLoss, 3) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <p className="px-5 py-3 text-[11px] leading-relaxed text-ink-500">
            The comparison is not used to select a winner automatically. Validate on real historical results before
            adding feature-heavy models such as XGBoost or LightGBM.
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHead
          title="Calibration"
          hint="If the model says 60%, roughly 60% of comparable outcomes should land. The two lines should sit on top of each other."
        />
        <CardBody className="space-y-4">
          <CalibrationChart bins={calibration} />
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-ink-500">
            <span>
              Mean absolute calibration error{" "}
              <span className="font-mono text-ink-800">{result.evaluated > 0 ? pct(calibrationError) : "—"}</span>
            </span>
            <span>
              Draw share predicted{" "}
              <span className="font-mono text-ink-800">
                {result.evaluated > 0 ? pct(reports[0]?.draws.predictedShare ?? 0) : "—"}
              </span>{" "}
              vs observed{" "}
              <span className="font-mono text-ink-800">
                {result.evaluated > 0 ? pct(reports[0]?.draws.observedShare ?? 0) : "—"}
              </span>
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead className="text-[10px] uppercase tracking-[0.12em] text-ink-500">
                <tr className="border-b border-ink-900/10">
                  <th className="py-2 pr-3 font-medium">Probability bin</th>
                  <th className="px-3 py-2 text-right font-medium">Samples</th>
                  <th className="px-3 py-2 text-right font-medium">Mean predicted</th>
                  <th className="px-3 py-2 text-right font-medium">Observed</th>
                </tr>
              </thead>
              <tbody>
                {calibration.map((bin) => (
                  <tr key={`${bin.lower}-${bin.upper}`} className="border-b border-ink-900/[0.08] last:border-0">
                    <td className="py-2 pr-3 text-ink-700">
                      {Math.round(bin.lower * 100)}–{Math.round(bin.upper * 100)}%
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-ink-600">{bin.count}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-ink-700">{pct(bin.meanPredicted)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-ink-900">{pct(bin.observedRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardBody>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHead title="By market" hint="Derived markets are consistent with the score matrix, but they are not equally reliable." />
          <CardBody className="p-0">
            <div className="overflow-x-auto">
            <table className="w-full min-w-[440px] text-left text-xs">
              <thead className="text-[10px] uppercase tracking-[0.12em] text-ink-500">
                <tr className="border-b border-ink-900/10">
                  <th className="px-5 py-2 font-medium">Market</th>
                  <th className="px-3 py-2 text-right font-medium">Hit rate</th>
                  <th className="px-3 py-2 text-right font-medium">Brier</th>
                  <th className="px-3 py-2 text-right font-medium">Log loss</th>
                </tr>
              </thead>
              <tbody>
                {[
                  { label: "Match result (1X2)", metrics: result },
                  { label: "Total goals 2.5", metrics: overUnder25 },
                  { label: "Both teams to score", metrics: btts },
                ].map((row) => (
                  <tr key={row.label} className="border-b border-ink-900/[0.08] last:border-0">
                    <td className="px-5 py-2.5 text-ink-800">{row.label}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-900">
                      {row.metrics.evaluated > 0 ? pct(row.metrics.accuracy, 1) : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-600">
                      {row.metrics.evaluated > 0 ? number(row.metrics.brier, 3) : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-600">
                      {row.metrics.evaluated > 0 ? number(row.metrics.logLoss, 3) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHead title="By competition" hint="Performance is never pooled into a single headline without breaking it down." />
          <CardBody className="p-0">
            <div className="overflow-x-auto">
            <table className="w-full min-w-[500px] text-left text-xs">
              <thead className="text-[10px] uppercase tracking-[0.12em] text-ink-500">
                <tr className="border-b border-ink-900/10">
                  <th className="px-5 py-2 font-medium">Competition</th>
                  <th className="px-3 py-2 text-right font-medium">Evaluated</th>
                  <th className="px-3 py-2 text-right font-medium">Hit rate</th>
                  <th className="px-3 py-2 text-right font-medium">ROI</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((report) => (
                  <tr key={report.competitionId} className="border-b border-ink-900/[0.08] last:border-0">
                    <td className="px-5 py-2.5">
                      <p className="text-ink-800">{report.competitionId.replace("comp-", "").toUpperCase()}</p>
                      <p className="text-[10px] text-ink-500">
                        from {report.evaluationWindowStart ? formatShortDate(report.evaluationWindowStart) : "—"}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-600">
                      {report.result.evaluated}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-900">
                      {report.result.evaluated > 0 ? pct(report.result.accuracy, 1) : "—"}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                        report.result.roi >= 0 ? "text-verify-700" : "text-alert-600"
                      }`}
                    >
                      {report.result.bets > 0 ? signedPct(report.result.roi) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHead title="Method" hint="The rules that make these numbers meaningful." />
        <CardBody className="grid gap-3 text-xs leading-relaxed text-ink-600 sm:grid-cols-2">
          <p>
            <span className="text-ink-800">Point-in-time fits.</span> The model is refitted for every evaluated fixture
            using only earlier kickoffs, with a minimum training window of{" "}
            {reports[0]?.minimumTrainingMatches ?? 60} matches.
          </p>
          <p>
            <span className="text-ink-800">Probabilities are validated.</span> Outcomes must sum to one, scoreline mass
            must be normalised, and every derived market is checked against the matrix in the engine test script.
          </p>
          <p>
            <span className="text-ink-800">Calibration is separate from accuracy.</span> Picking the right side is not
            the same as being well calibrated; both are reported, and both can fail independently.
          </p>
          <p>
            <span className="text-ink-800">ROI is flat-stake and pre-stake-sizing.</span> It uses only selections the
            engine classified as value, settled at the captured closing price. It is not a promise of returns.
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
