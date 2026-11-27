import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { getDatasetMeta } from "@/lib/data/store";
import { Nav } from "@/components/nav";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "ODDSINTEL — football analysis",
  description:
    "Global football intelligence: fixtures, statistics, odds, model probabilities and auditable value assessment.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const requestHeaders = await headers();
  if (requestHeaders.get("x-oddsintel-pathname") === "/login") {
    return (
      <html lang="en">
        <body className="min-h-screen bg-paper text-ink-900 antialiased">{children}</body>
      </html>
    );
  }

  const meta = await getDatasetMeta();
  const feedLabel = meta.dataError
    ? "Data unavailable"
    : meta.hasSnapshot
      ? "Live data"
      : "Awaiting first sync";
  const feedHealthy = meta.hasSnapshot && !meta.dataError;

  return (
    <html lang="en">
      <body className="min-h-screen bg-paper text-ink-900 antialiased">
        <div className="min-h-screen lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
          <aside className="sticky top-0 z-40 hidden h-screen flex-col border-r border-ink-200 bg-surface lg:flex">
            <div className="border-b border-ink-100 px-5 py-6">
              <Link href="/" className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-ink-900 font-mono text-xs font-bold tracking-tight text-white">
                  OI
                </span>
                <span>
                  <span className="block text-sm font-bold tracking-tight text-ink-950">ODDSINTEL</span>
                  <span className="mt-0.5 block text-[10px] text-ink-500">Football analytics</span>
                </span>
              </Link>
              <div className="mt-5 flex items-center gap-2 rounded-lg border border-ink-100 bg-paper px-3 py-2.5">
                <span className={`h-2 w-2 rounded-full ${feedHealthy ? "bg-verify-500" : "bg-caution-500"}`} />
                <div>
                  <p className="text-[11px] font-semibold text-ink-800">{feedLabel}</p>
                  <p className="text-[10px] text-ink-500">Provider health in Data health</p>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto py-6">
              <Nav />
            </div>

            <div className="border-t border-ink-100 px-5 py-4">
              <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-ink-400">Data snapshot</p>
              <p className="mt-2 text-[11px] text-ink-600">
                {meta.historicalMatches.toLocaleString("en-GB")} results · {meta.oddsSnapshots.toLocaleString("en-GB")} prices
              </p>
              <p className="mt-1 text-[10px] text-ink-400">Model dc-poisson-elo-0.1.0</p>
            </div>
          </aside>

          <div className="min-w-0">
            <header className="sticky top-0 z-30 border-b border-ink-200 bg-surface/95 backdrop-blur">
              <div className="flex min-h-[62px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
                <div className="flex items-center gap-3">
                  <Link href="/" className="flex items-center gap-2 lg:hidden">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-ink-900 font-mono text-[10px] font-bold text-white">
                      OI
                    </span>
                    <span className="text-xs font-bold tracking-tight text-ink-900">ODDSINTEL</span>
                  </Link>
                  <div className="hidden lg:block">
                    <p className="text-xs font-semibold text-ink-800">Analysis workspace</p>
                    <p className="mt-0.5 text-[10px] text-ink-400">Model · market · data</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold ${
                      feedHealthy
                        ? "border-verify-600/20 bg-verify-600/[0.06] text-verify-700"
                        : "border-caution-500/25 bg-caution-500/[0.08] text-caution-700"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${feedHealthy ? "bg-verify-600" : "bg-caution-500"}`} />
                    {feedLabel}
                  </span>
                  <span className="hidden text-[10px] text-ink-400 sm:inline">
                    Updated {new Date(meta.generatedAt).toISOString().slice(0, 16).replace("T", " ")} UTC
                  </span>
                </div>
              </div>
              <div className="border-t border-ink-100 px-2 lg:hidden">
                <Nav />
              </div>
            </header>

            <main className="mx-auto w-full max-w-[1680px] px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
              <div className="mb-5 flex items-start gap-3 rounded-lg border border-caution-500/20 bg-caution-500/[0.06] px-3.5 py-3">
                <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-caution-500" />
                <div>
                  <p className="text-[11px] font-semibold text-caution-700">
                    {feedHealthy ? "Live data status" : "Live data unavailable"}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-ink-600">
                    {meta.dataError ??
                      (meta.hasSnapshot
                        ? `${meta.providerNotice} Last provider sync: ${new Date(meta.generatedAt).toISOString().slice(0, 16).replace("T", " ")} UTC.`
                        : `${meta.providerNotice} No live snapshot has been ingested yet. Configure Vercel Cron and run the protected ingestion endpoint.`)}
                    {meta.lastIngestionWarnings.length > 0 ? ` ${meta.lastIngestionWarnings[0]}` : ""}
                  </p>
                </div>
              </div>
              {children}
            </main>

            <footer className="mx-auto w-full max-w-[1680px] px-4 pb-8 sm:px-6 lg:px-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-200 pt-4 text-[10px] text-ink-400">
                <p>Probabilities are estimates, not guarantees. This workspace is for analysis, not betting advice.</p>
                <p>Cutoff {new Date(meta.generatedAt).toISOString().slice(0, 16).replace("T", " ")} UTC</p>
              </div>
            </footer>
          </div>
        </div>
      </body>
    </html>
  );
}
