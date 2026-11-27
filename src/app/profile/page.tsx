import Link from "next/link";
import { Card, CardBody, CardHead } from "@/components/ui";

export const dynamic = "force-dynamic";

const SHORTCUTS = [
  { href: "/quick-analysis", title: "Quick analysis", description: "Resolve a pasted fixture list or searchable PDF." },
  { href: "/performance", title: "Model performance", description: "Review walk-forward validation and calibration." },
  { href: "/pipeline", title: "Data health", description: "Check live providers, sync status and data quality." },
  { href: "/bet-builder", title: "Bet builder", description: "Explore independent, modelled selections." },
];

export default function ProfilePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header>
        <p className="eyebrow text-accent-600">Workspace</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink-900">Profile & settings</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-500">
          Explore ODDSINTEL tools without an account while sign-in is paused.
        </p>
      </header>

      <Card>
        <CardHead title="Sign-in temporarily disabled" hint="The workspace is currently available without an account." />
      </Card>

      <Card>
        <CardHead title="More from ODDSINTEL" hint="Additional analysis and system tools." />
        <CardBody className="grid gap-2 sm:grid-cols-2">
          {SHORTCUTS.map((shortcut) => (
            <Link
              key={shortcut.href}
              href={shortcut.href}
              className="flex min-h-20 flex-col justify-center rounded-xl border border-ink-100 bg-ink-50 px-4 py-3 transition hover:border-accent-600/40"
            >
              <span className="text-sm font-semibold text-ink-900">{shortcut.title}</span>
              <span className="mt-1 text-[11px] leading-relaxed text-ink-500">{shortcut.description}</span>
            </Link>
          ))}
        </CardBody>
      </Card>
    </div>
  );
}
