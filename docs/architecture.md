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
Vercel Cron /api/cron/ingest       daily, protected by CRON_SECRET
       |
getProviders()                    live football and odds chains; no demo fallback
       |
merge prior + current feed         keep bounded real history and recent odds
       |
Supabase live_dataset_snapshots    one server-only current snapshot
       |
getFixtureViews()                  store: fit only with >=60 real matches
       |
+-- dashboard / fixtures / match pages read the same live views
+-- /api/* handlers serialise the same live data
+-- getRecommendations() excludes fixtures without a qualified model
+-- getBacktestReports() evaluates only stored real results
```

The store caches a snapshot for 30 seconds per process and memoises model fits/backtests. Before the
first successful ingestion it returns an explicit unavailable state; it never loads test fixtures.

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
    data/                  live Supabase snapshot, ingestion, repository cache; offline test dataset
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

The broader normalized schema in `supabase/migrations/0001_core_schema.sql` remains the intended
long-term production store. The current live sync writes a bounded app snapshot to
`live_dataset_snapshots` (migration `0003_live_dataset_snapshots.sql`) so the app can use real data
without requiring a full relational ingestion rewrite. It does not yet populate the normalized
football, odds, or prediction tables.

| Current snapshot concept | Stored JSON fields |
| --- | --- |
| competitions, seasons, teams, fixtures | `payload.competitions`, `.seasons`, `.teams`, `.fixtures` |
| historical results | `payload.history` |
| odds snapshots | `payload.odds` |
| provider sync status | `provider_status` |

## Background processing

Current scheduled ingestion:

```
Vercel Cron (daily 06:00 UTC, Authorization: Bearer CRON_SECRET)
  -> fetch fixtures and historical results through the live provider chain
  -> refresh odds for a bounded set of upcoming fixtures
  -> merge/dedupe with the existing snapshot
  -> upsert one server-only Supabase row
```

Provider calls are bounded to protect quotas. The normalized DB job queue, distributed quota ledger,
incremental per-competition backfill, and settlement worker remain future work.

## Security

- RLS is enabled on every table; users own their uploads, imports and bet slips.
- Fixture, odds and prediction writes are backend-only (service role).
- Every AI-returned selection is re-verified against stored predictions before publication.
- Uploaded documents belong in a private bucket with signed URLs, never public paths.
- Secrets stay server-side; `NEXT_PUBLIC_` is only for the Supabase URL and anon key.

## Next milestones

1. Move the bounded snapshot ingestion to the normalized competition/fixture/odds tables.
2. Add incremental per-competition historical backfill and verify provider pagination/coverage.
3. Supabase Auth UI and per-user uploads.
4. SportyBet PDF extraction (`pdf-parse` + OCR fallback) with user confirmation before trust.
5. Cron endpoints plus the queue worker.
6. Corner, card and half-time models with their own training data.
7. Isotonic/Platt calibration once a settled sample exists.
8. Shadow mode for several weeks before any recommendation is treated as live.
