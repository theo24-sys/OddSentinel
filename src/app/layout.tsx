import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { getDatasetMeta } from "@/lib/data/store";
import { Nav } from "@/components/nav";
import { Icon } from "@/components/icons";
import { BrandMark } from "@/components/brand-mark";
import { NotificationButton } from "@/components/notification-button";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "ODDSINTEL — football intelligence",
  description: "Mobile-first football intelligence with live data, transparent probabilities and model accountability.",
  icons: {
    icon: "/oddsintel-mark.png",
    apple: "/oddsintel-mark.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#080e19",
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
  const feedLabel = meta.dataError ? "Data issue" : meta.hasSnapshot ? "Live data" : "Awaiting sync";
  const feedHealthy = meta.hasSnapshot && !meta.dataError;
  const noticeMessage =
    meta.dataError ??
    (meta.hasSnapshot
      ? meta.providerNotice
      : `${meta.providerNotice} No live snapshot has been ingested yet.`);

  return (
    <html lang="en">
      <body className="min-h-screen bg-paper text-ink-900 antialiased">
        <div className="min-h-screen lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
          <aside className="sticky top-0 z-40 hidden h-screen flex-col border-r border-ink-100 bg-surface lg:flex">
            <div className="border-b border-ink-100 px-5 py-6">
              <Link href="/" className="flex items-center gap-3">
                <BrandMark className="h-10 w-10" />
                <span>
                  <span className="block text-sm font-bold tracking-tight text-ink-950">ODDSINTEL</span>
                  <span className="mt-0.5 block text-[10px] text-ink-500">Football intelligence</span>
                </span>
              </Link>
              <div className="mt-5 flex items-center gap-2 rounded-xl border border-ink-100 bg-paper px-3 py-2.5">
                <span className={`h-2 w-2 rounded-full ${feedHealthy ? "bg-verify-500" : "bg-caution-500"}`} />
                <div>
                  <p className="text-[11px] font-semibold text-ink-800">{feedLabel}</p>
                  <p className="text-[10px] text-ink-500">Provider status & sync</p>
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
            <header className="sticky top-0 z-30 border-b border-ink-100 bg-paper/90 backdrop-blur-xl">
              <div className="flex min-h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
                <div className="min-w-0">
                  <Link href="/" className="flex items-center gap-2 lg:hidden">
                    <BrandMark className="h-9 w-9" />
                    <span>
                      <span className="block text-xs font-bold tracking-tight text-ink-900">ODDSINTEL</span>
                      <span className="mt-0.5 block text-[9px] text-ink-500">Football intelligence</span>
                    </span>
                  </Link>
                  <div className="hidden lg:block">
                    <p className="text-sm font-semibold text-ink-900">Football intelligence</p>
                    <p className="mt-0.5 text-[10px] text-ink-500">Model · market · data</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[10px] font-semibold sm:inline-flex ${
                    feedHealthy
                      ? "border-verify-600/25 bg-verify-600/[0.08] text-verify-700"
                      : "border-caution-500/25 bg-caution-500/[0.08] text-caution-700"
                  }`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${feedHealthy ? "bg-verify-600" : "bg-caution-500"}`} />
                    {feedLabel}
                  </span>
                  <NotificationButton
                    attention={!feedHealthy || meta.lastIngestionWarnings.length > 0}
                    message={noticeMessage}
                    warnings={meta.lastIngestionWarnings}
                  />
                  <Link
                    href="/profile"
                    aria-label="Open profile"
                    className="grid h-11 w-11 place-items-center rounded-xl border border-ink-100 bg-surface text-ink-600 transition hover:border-accent-600/40 hover:text-accent-600"
                  >
                    <Icon name="profile" />
                  </Link>
                </div>
              </div>
            </header>

            <main className="mx-auto w-full max-w-[1680px] min-w-0 px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 lg:px-8 lg:py-7 lg:pb-6">
              {!feedHealthy || meta.lastIngestionWarnings.length > 0 ? (
                <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-caution-500/20 bg-caution-500/[0.06] px-3 py-2.5">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-caution-500" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-caution-700">{feedHealthy ? "Data quality notice" : "Live data status"}</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-ink-600">
                      {noticeMessage}
                      {meta.lastIngestionWarnings[0] ? ` ${meta.lastIngestionWarnings[0]}` : ""}
                    </p>
                  </div>
                </div>
              ) : null}
              {children}
            </main>

            <footer className="mx-auto hidden w-full max-w-[1680px] px-4 pb-8 sm:px-6 lg:block lg:px-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 pt-4 text-[10px] text-ink-500">
                <p>Probabilities are estimates, not guarantees. This workspace is for analysis, not betting advice.</p>
                <p>Cutoff {new Date(meta.generatedAt).toISOString().slice(0, 16).replace("T", " ")} UTC</p>
              </div>
            </footer>
          </div>
        </div>
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-ink-100 bg-surface/95 pt-1 shadow-[0_-8px_24px_rgba(0,0,0,0.2)] backdrop-blur-xl pb-[env(safe-area-inset-bottom)] lg:hidden">
          <Nav variant="mobile" />
        </div>
      </body>
    </html>
  );
}
