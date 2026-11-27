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
- Supabase schema and RLS policies (`supabase/migrations`).

### Important: the data is simulated

No football or odds provider credentials are configured in this checkout. The three live football
adapters and three odds adapters are implemented and wired through the failover chain, but with no
keys every call resolves to the deterministic simulated dataset (`src/lib/data/dataset.ts`), so the
engine, the gating and the measurement pipeline can be exercised end to end. Every page says so. **Performance figures in this
build are not evidence of real-world profitability.**

## Quick start

```bash
bun install
bun run dev          # http://127.0.0.1:3000
bun run typecheck    # tsc --noEmit
bun run check:engine # engine and data acceptance checks
bun run build
```

Copy `.env.example` to `.env` and fill in only what you need. With no variables set the app runs on
demo data without Groq.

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

Pages: `/` desk, `/fixtures`, `/match/[id]`, `/opportunities`, `/quick-analysis`, `/bet-builder`,
`/performance`, `/pipeline` (provider chain health and quota).

API: `/api/fixtures`, `/api/fixtures/[id]`, `/api/predictions`, `/api/recommendations`,
`/api/imports/text`, `/api/bet-builder`, `/api/performance`, `/api/analysis/match/[id]`,
`/api/analysis/daily`.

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
is never guessed. When all live providers are exhausted the call falls back to the simulated dataset
and is marked `degraded`.

The ledger is per-process memory. A multi-instance deployment should move it to Postgres or Redis;
`/pipeline` shows the live state and `/api/providers` returns it as JSON.

Run the offline failover checks with `bun run check:providers` — 31 checks covering failover,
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

## Not built yet

- Credential-backed ingestion into the database. The three football adapters and three odds adapters
  are implemented and wired through the failover chain, but they have not been exercised against live
  keys here, and the pages still read the in-memory demo store.
- Supabase persistence: the SQL exists, but the repository layer still reads the in-memory demo store.
- Authentication UI and per-user uploads; SportyBet PDF extraction and OCR fallback.
- Vercel Cron endpoints and the database job queue worker.
- Corner, card, first-half and player-prop models. These are shown as unsupported rather than derived
  from goals, because deriving them would be fabrication.
- Staking/bankroll management beyond flat-stake reporting.

The database migrations have not been executed here (no Postgres instance is available in this
environment); review them against your project before applying.
