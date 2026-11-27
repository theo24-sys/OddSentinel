# ODDSINTEL

Global football intelligence: fixtures, statistics, bookmaker odds, model probabilities and an
auditable value assessment. The platform separates four responsibilities that are usually fused into
one AI call:

1. **Data acquisition** — provider adapters (`src/lib/providers`).
2. **Mathematical prediction** — Poisson/Dixon-Coles goal model, Elo, recency weighting (`src/lib/engine`).
3. **AI interpretation** — Groq explains verified numbers, it never computes them (`src/lib/groq`).
4. **Recommendation publication** — gating by data quality, confidence and price freshness (`src/lib/engine/value.ts`).

## What runs in this build

- Next.js 15 App Router, TypeScript, Tailwind CSS v4.
- A real prediction engine: time-decayed attack/defence fit, Elo, fitted Dixon-Coles rho, scoreline
  matrix, and market derivation for 1X2, double chance, totals, BTTS, team totals, correct score,
  Asian and European handicap.
- De-vig, expected value, confidence and a publication gate. No price means no value claim, and an
  edge that does not clear the model's own standard error is not sold as value.
- Shadow mode: when the backtest ROI is not positive the board says so and the selections are framed as
  tracking, not advice.
- A chronological walk-forward backtest with Brier score, log loss, calibration bins and flat-stake ROI.
- Structured Groq integration (schemas, retries, timeouts, token logging) with backend verification of
  every AI-returned selection and a deterministic fallback when no key is configured.
- Plain-text fixture import with deterministic parsing and ambiguity-aware fixture resolution.
- A bet builder with correlation handling.
- Supabase phone OTP sign-in with cookie-backed sessions and authentication required for workspace pages and APIs.
- Supabase schema and RLS policies (`supabase/migrations`).

### Live data only

Application pages and APIs read a scheduled live-data snapshot from Supabase. Provider errors are
surfaced and never replaced with generated fixtures, results, odds or performance figures. The
deterministic dataset in `src/lib/data/dataset.ts` is used only by offline engine checks.

The first ingestion is scheduled daily at 06:00 UTC by Vercel Cron. Before the first successful
sync, the UI shows an explicit unavailable state. Model output is withheld until a competition has
at least 60 real historical matches; performance remains unavailable until there are evaluated
real fixtures.

## Quick start

```bash
bun install
bun run dev          # http://127.0.0.1:3000
bun run typecheck    # tsc --noEmit
bun run check:engine # engine and data acceptance checks
bun run build
```

Copy `.env.example` to `.env` and configure the providers, Supabase server credentials and
`CRON_SECRET`. Enable Phone under Supabase Auth providers and configure an SMS delivery provider.
Apply the migrations, including `0003_live_dataset_snapshots.sql`, then deploy.
Phone OTP is handled by Supabase Auth (not the MSG91 client widget); configure a supported SMS provider
or a Supabase custom SMS hook in the Auth settings.
Vercel Cron runs the first sync on its next schedule. To trigger it manually, send a GET request to
`/api/cron/ingest` with `Authorization: Bearer <CRON_SECRET>`.

| Variable | Used for |
| --- | --- |
| `GROQ_API_KEY`, `GROQ_MODEL` | AI interpretation of verified output |
| `API_FOOTBALL_KEY`, `SPORTMONKS_API_TOKEN`, `FOOTBALL_DATA_TOKEN` | Football chain, tried in that order |
| `ODDS_API_KEY` | The Odds API (first odds provider) |
| `*_MINUTE_LIMIT`, `*_DAILY_LIMIT` | Per-provider quota overrides (see `.env.example`) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Database, auth, storage |
| `CRON_SECRET`, `INTERNAL_WORKER_SECRET` | Protected scheduled endpoints |
| `ENGINE_HALF_LIFE_DAYS`, `ENGINE_RHO`, `ENGINE_MARKET_BLEND` | Engine configuration |

Secrets stay server-side. Nothing sensitive is exposed through `NEXT_PUBLIC_` variables.

## Routes

Pages: `/login` (phone OTP), `/` desk, `/fixtures`, `/match/[id]`, `/opportunities`,
`/quick-analysis`, `/bet-builder`, `/performance`, `/pipeline` (provider chain health and quota).

API: `/api/fixtures`, `/api/fixtures/[id]`, `/api/predictions`, `/api/recommendations`,
`/api/imports/text`, `/api/bet-builder`, `/api/performance`, `/api/analysis/match/[id]`,
`/api/analysis/daily`, `/api/cron/ingest` (protected).

## Provider failover

Football and odds each have a chain of three independent APIs (`src/lib/providers`):

| Capability | Order | Credential |
| --- | --- | --- |
| Football | API-Football → Sportmonks → football-data.org | `API_FOOTBALL_KEY`, `SPORTMONKS_API_TOKEN`, `FOOTBALL_DATA_TOKEN` |
| Odds | The Odds API → API-Football odds → Sportmonks odds | `ODDS_API_KEY`, plus the two above |

Each provider can hold a pool of credentials, because one plan often ships several keys with their
own quotas. Set them comma-separated in the base variable (`ODDS_API_KEY=key1,key2,key3`) or as
`KEY_2`/`KEY_3` extras; the adapters read the active key at request time. A 429, an exhausted quota
or a rejected key rotates to the next key of the same provider before the chain leaves it, and the
rotation budget is capped per minute and per day so a fully spent pool still trips the cooldown.
Groq works the same way: three keys rotate on a 429.

Every key has its own budget (`limits.ts`): per-minute and per-day counters, a reserve, and a
cooldown. Quota headers from the provider override the local count when they report less. Failures
are classified — 429 honours `Retry-After`, 401/403 pauses the key for 30 minutes, 5xx/timeouts back
off exponentially and open the circuit after three, malformed JSON pauses briefly — and every one of
them moves the request to the next provider. Results carry an attempt log, so the source of a number
is never guessed. When all live providers are exhausted the operation returns an error; it never
falls back to generated data.

The ledger is per-process memory. A multi-instance deployment should move it to Postgres or Redis;
`/pipeline` shows the live state and `/api/providers` returns it as JSON.

Run the offline failover checks with `bun run check:providers` — 33 checks covering failover,
cooldowns, the circuit breaker and credential rotation.

Production credentials live in Vercel, not in the repo. `bun run env:push` upserts every variable in
`.env` into the project's Production, Preview and Development environments using `VERCEL_TOKEN`
(plus `VERCEL_TEAM_ID`/`VERCEL_PROJECT` for a team or differently named project); it prints variable
names only, never values.

## Engine in one paragraph

For each competition the model fits attack and defence parameters by weighted iterative proportional
fitting on historical results, with weights `w = 0.5^(daysAgo / halfLife)`. Expected goals come from
`exp(mu ± homeAdvantage + attack - defence)`. A Dixon-Coles correction is applied to the four low
scorelines, with `rho` fitted by maximum likelihood rather than hard-coded. The resulting scoreline
matrix is truncated at 8 goals, normalised, and every supported market is read from it. Probabilities
are blended 15% toward the no-vig market price, then compared with the best available decimal price.

See `docs/prediction-methodology.md` for formulas, thresholds and the deliberate deviations.

## Current limits

- The scheduled feed stores a bounded application snapshot in Supabase. It does not yet populate
  the normalized competition/fixture/odds tables from the broader schema.
- Provider responses may be paginated or plan-limited; verify coverage in `/pipeline` and the
  ingestion report before relying on model output.
- Per-user uploads; SportyBet PDF extraction and OCR fallback.
- A persistent distributed provider-quota ledger and database job queue worker.
- Corner, card, first-half and player-prop models. These are shown as unsupported rather than derived
  from goals, because deriving them would be fabrication.
- Staking/bankroll management beyond flat-stake reporting.

Apply migration `0003_live_dataset_snapshots.sql` to the linked Supabase project before the first
scheduled ingestion.
