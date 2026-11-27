# Architecture

## Four separated responsibilities

```
Provider adapters  ->  Prediction engine  ->  Groq interpretation  ->  Publication
(data acquisition)     (mathematics)          (explanation)            (gating + audit)
```

The dependency direction is one-way: the engine never imports Groq or the provider layer, and the AI
layer never computes a probability. This is what makes the output testable and auditable.

## Data flow (current build)

```
getDemoDataset()                  simulated fixtures, results, odds
       |
getProviders()                    provider adapters (demo today)
       |
getFixtureViews()                 store: fit LeagueModel per competition, predict each fixture
       |
+-- dashboard / fixtures / match pages read the same view objects
+-- /api/* handlers serialise the same objects
+-- getRecommendations() flattens market rows and ranks by expected value
+-- getBacktestReports() runs walk-forward evaluation on demand (memoised)
```

Everything is memoised per process in `src/lib/data/store.ts` via a `globalThis` cache, so a page render
does not refit the league model per request.

## Folder map

```
src/
  app/                     routes and pages
    api/                   fixtures, predictions, recommendations, imports, bet-builder, analysis, performance
    match/[id]/            match centre
  components/              presentation + client panels
  lib/
    domain/types.ts        shared domain types, market and coverage definitions
    engine/                poisson, strength/elo/form, markets, value, config, model, predict,
                           calibration, backtest, coupon
    providers/             FootballProvider / OddsProvider interfaces + demo adapters
    data/                  simulated dataset, seeded RNG, repository cache
    imports/               deterministic text parsing and fixture resolution
    groq/                  client, prompts, schemas, analysis and verification
    format.ts              display formatting
scripts/engine-check.ts    acceptance checks
supabase/migrations/       schema + RLS
docs/                      methodology and architecture
```

## Provider independence

`FootballProvider` and `OddsProvider` are the only contracts the ingestion side must satisfy:

```ts
interface FootballProvider {
  getCompetitions(): Promise<ProviderResult<Competition[]>>;
  getTeams(competitionId: string): Promise<ProviderResult<Team[]>>;
  getFixtures(from: Date, to: Date): Promise<ProviderResult<Fixture[]>>;
  getFixture(externalId: string): Promise<ProviderResult<Fixture | null>>;
  getTeamStatistics(teamId: string): Promise<ProviderResult<TeamStatisticsSnapshot | null>>;
  getResults(from: Date, to: Date): Promise<ProviderResult<HistoricalMatch[]>>;
  getLineups(fixtureId: string): Promise<ProviderResult<unknown[]>>;
}
```

Provider ids are stored in `provider_mappings`; no external id is ever a primary key. Adding
API-Football or Sportmonks means writing one adapter and swapping it in `getProviders()`.

## Persistence

The SQL in `supabase/migrations` is the intended production store. The repository layer currently reads
the in-memory demo dataset. The mapping is direct:

| Store concept | Table |
| --- | --- |
| competitions, seasons, teams, fixtures | same names |
| historical results | `fixture_result_revisions` (latest revision per fixture) |
| odds snapshots | `odds_snapshots` (immutable, one row per capture) |
| prediction output | `prediction_runs` + `predictions`, one row per market selection |
| settlement | `prediction_settlements` (win/loss/void/push/half-win/half-loss) |
| AI reports | `analysis_reports` (payload plus rejected selections) |
| jobs | `analysis_jobs` + `job_runs` with idempotency keys |

Predictions are immutable: a re-run creates a new `prediction_runs` row with a new idempotency key, so
yesterday's recommendation cannot be rewritten after the result is known.

## Background processing

Designed, not yet wired:

```
Vercel Cron (UTC, secret header)
  -> insert analysis_jobs rows (idempotency key)
  -> Supabase Queue / pgmq
  -> worker claims job (locked_by, locked_at), processes, records job_runs
  -> fixture sync | odds refresh | prediction generation | settlement
```

Vercel function duration limits mean one request must not analyse a whole season. Each job handles a
bounded batch and re-queues itself if work remains.

## Security

- RLS is enabled on every table; users own their uploads, imports and bet slips.
- Fixture, odds and prediction writes are backend-only (service role).
- Every AI-returned selection is re-verified against stored predictions before publication.
- Uploaded documents belong in a private bucket with signed URLs, never public paths.
- Secrets stay server-side; `NEXT_PUBLIC_` is only for the Supabase URL and anon key.

## Next milestones

1. Implement a live football adapter and verify coverage against a sample of global competitions.
2. Persist to Supabase and move the repository layer onto SQL.
3. Supabase Auth UI and per-user uploads.
4. SportyBet PDF extraction (`pdf-parse` + OCR fallback) with user confirmation before trust.
5. Cron endpoints plus the queue worker.
6. Corner, card and half-time models with their own training data.
7. Isotonic/Platt calibration once a settled sample exists.
8. Shadow mode for several weeks before any recommendation is treated as live.
