import { QuickAnalysisForm } from "@/components/quick-analysis-form";
import { Card, CardBody, CardHead } from "@/components/ui";

export const dynamic = "force-dynamic";

export default function QuickAnalysisPage() {
  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-verify-600/80">Manual entry</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight md:text-3xl">Quick analysis</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-500">
          Submit a coupon as plain text. The deterministic parser reads the fixture lines, resolves them against the
          fixture database and returns the model view — no AI is required to get a probability.
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <QuickAnalysisForm />
        </div>

        <div className="space-y-4">
          <Card>
            <CardHead title="How resolution works" />
            <CardBody className="space-y-2 text-xs leading-relaxed text-ink-600">
              <p>
                Team names are normalised (accents, punctuation and generic suffixes such as FC or AFC) and scored against
                the fixture database.
              </p>
              <p>
                If two fixtures score within 0.04 of each other the line is marked ambiguous rather than guessed, because
                a wrong fixture match produces a confident answer about the wrong match.
              </p>
              <p>
                Competition hints in brackets and a kickoff time are read when supplied; trailing odds columns are
                ignored.
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHead title="Markets analysed" />
            <CardBody className="space-y-1.5 text-xs text-ink-600">
              {[
                "Match result (1X2)",
                "Double chance",
                "Total goals (1.5 / 2.5 / 3.5)",
                "Both teams to score",
                "Team total goals",
                "Correct score",
                "Asian handicap",
                "European handicap",
              ].map((market) => (
                <p key={market} className="flex items-center gap-2">
                  <span aria-hidden className="h-1 w-1 rounded-full bg-verify-600/70" />
                  {market}
                </p>
              ))}
              <p className="pt-2 text-[11px] text-ink-500">
                Corners, cards, first-half and player markets are not modelled, so they are never priced from goals.
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHead title="SportyBet PDFs" hint="Next milestone" />
            <CardBody className="text-xs leading-relaxed text-ink-600">
              The upload pipeline, OCR fallback and storage bucket are specified in the database migration and the
              architecture notes, but PDF extraction is not wired in this build. Prices read from a PDF will be stored as
              unverified until a user confirms them.
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
