-- ODDSINTEL — initial schema
-- Foundation migration. Internal primary keys are UUIDs; provider identifiers live in
-- provider_mappings so no supplier id is ever the identity of a row.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------------
create type public.user_role as enum ('user', 'admin', 'analyst');
create type public.coverage_level as enum ('A', 'B', 'C');
create type public.fixture_status as enum ('scheduled', 'live', 'finished', 'postponed', 'cancelled', 'abandoned');
create type public.recommendation_status as enum (
  'STRONG_VALUE', 'POTENTIAL_VALUE', 'NEUTRAL', 'AVOID', 'INSUFFICIENT_DATA', 'EXPIRED', 'SUSPENDED'
);
create type public.settlement_result as enum ('pending', 'win', 'loss', 'void', 'push', 'half_win', 'half_loss');
create type public.job_status as enum ('queued', 'running', 'succeeded', 'failed', 'dead');
create type public.extraction_status as enum ('pending', 'processing', 'succeeded', 'failed', 'needs_review');

-- ---------------------------------------------------------------------------
-- A. Football reference data
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role public.user_role not null default 'user',
  timezone text not null default 'Africa/Nairobi',
  created_at timestamptz not null default now()
);

create table public.countries (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  iso_code char(2) unique,
  created_at timestamptz not null default now()
);

create table public.competitions (
  id uuid primary key default gen_random_uuid(),
  country_id uuid references public.countries(id) on delete set null,
  name text not null,
  competition_type text,
  is_active boolean not null default true,
  coverage jsonb not null default '{}'::jsonb,
  coverage_level public.coverage_level not null default 'C',
  created_at timestamptz not null default now(),
  unique (name, country_id)
);

create table public.seasons (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  name text not null,
  start_date date,
  end_date date,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  unique (competition_id, name)
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  short_name text,
  country_id uuid references public.countries(id) on delete set null,
  created_at timestamptz not null default now()
);

create index teams_name_idx on public.teams (lower(name));

create table public.venues (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text,
  country_id uuid references public.countries(id) on delete set null
);

create table public.fixtures (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  season_id uuid not null references public.seasons(id) on delete cascade,
  home_team_id uuid not null references public.teams(id),
  away_team_id uuid not null references public.teams(id),
  venue_id uuid references public.venues(id) on delete set null,
  kickoff_at timestamptz not null,
  status public.fixture_status not null default 'scheduled',
  home_score integer check (home_score >= 0),
  away_score integer check (away_score >= 0),
  data_quality jsonb not null default '{}'::jsonb,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  constraint fixtures_distinct_teams check (home_team_id <> away_team_id),
  -- prevents duplicate fixture ingestion for the same pairing and kickoff
  unique (competition_id, season_id, home_team_id, away_team_id, kickoff_at)
);

create index fixtures_kickoff_idx on public.fixtures (kickoff_at);
create index fixtures_competition_idx on public.fixtures (competition_id, kickoff_at);

-- Provider identifiers are mapped, never used as primary keys.
create table public.provider_mappings (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  entity_type text not null check (entity_type in ('competition', 'season', 'team', 'fixture', 'bookmaker', 'market')),
  external_id text not null,
  internal_id uuid not null,
  created_at timestamptz not null default now(),
  unique (provider, entity_type, external_id)
);

create index provider_mappings_internal_idx on public.provider_mappings (entity_type, internal_id);

-- The result of a fixture is versioned: a provider correction is a new revision, never an
-- in-place overwrite of history.
create table public.fixture_result_revisions (
  id uuid primary key default gen_random_uuid(),
  fixture_id uuid not null references public.fixtures(id) on delete cascade,
  home_score integer not null check (home_score >= 0),
  away_score integer not null check (away_score >= 0),
  provider text not null,
  source_payload jsonb not null default '{}'::jsonb,
  recorded_at timestamptz not null default now(),
  supersedes_id uuid references public.fixture_result_revisions(id) on delete set null
);

create index fixture_result_revisions_fixture_idx
  on public.fixture_result_revisions (fixture_id, recorded_at desc);

-- ---------------------------------------------------------------------------
-- B. Match intelligence
-- ---------------------------------------------------------------------------
create table public.team_statistics (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  competition_id uuid not null references public.competitions(id) on delete cascade,
  season_id uuid not null references public.seasons(id) on delete cascade,
  matches_played integer not null default 0,
  goals_scored numeric,
  goals_conceded numeric,
  xg numeric,
  xga numeric,
  shots_per_game numeric,
  shots_on_target_per_game numeric,
  corners_per_game numeric,
  cards_per_game numeric,
  source text not null,
  captured_at timestamptz not null default now(),
  unique (team_id, competition_id, season_id, source)
);

create table public.fixture_statistics (
  id uuid primary key default gen_random_uuid(),
  fixture_id uuid not null references public.fixtures(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  statistics jsonb not null default '{}'::jsonb,
  source text not null,
  captured_at timestamptz not null default now()
);

create table public.lineups (
  id uuid primary key default gen_random_uuid(),
  fixture_id uuid not null references public.fixtures(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  formation text,
  is_confirmed boolean not null default false,
  players jsonb not null default '[]'::jsonb,
  source text not null,
  captured_at timestamptz not null default now()
);

create table public.team_news (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  fixture_id uuid references public.fixtures(id) on delete set null,
  news_type text not null check (news_type in ('injury', 'suspension', 'return', 'other')),
  description text not null,
  source text not null,
  reported_at timestamptz not null default now()
);

create table public.match_events (
  id uuid primary key default gen_random_uuid(),
  fixture_id uuid not null references public.fixtures(id) on delete cascade,
  team_id uuid references public.teams(id) on delete set null,
  minute integer,
  event_type text not null,
  detail jsonb not null default '{}'::jsonb,
  source text not null
);

-- ---------------------------------------------------------------------------
-- C. Betting intelligence
-- ---------------------------------------------------------------------------
create table public.bookmakers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  provider_key text
);

create table public.bet_markets (
  id uuid primary key default gen_random_uuid(),
  market_key text not null unique,
  market_name text not null,
  market_category text,
  requires_line boolean not null default false,
  is_supported boolean not null default false,
  unsupported_reason text,
  is_active boolean not null default true
);

insert into public.bet_markets (market_key, market_name, market_category, requires_line, is_supported) values
  ('1x2', 'Match Result (1X2)', 'result', false, true),
  ('double_chance', 'Double Chance', 'result', false, true),
  ('over_under', 'Total Goals', 'goals', true, true),
  ('btts', 'Both Teams To Score', 'goals', false, true),
  ('correct_score', 'Correct Score', 'goals', false, true),
  ('team_totals', 'Team Total Goals', 'goals', true, true),
  ('asian_handicap', 'Asian Handicap', 'handicap', true, true),
  ('european_handicap', 'European Handicap', 'handicap', true, true),
  ('first_half', 'First Half Markets', 'period', false, false),
  ('corners', 'Corners', 'count', true, false),
  ('cards', 'Cards', 'count', true, false),
  ('player_props', 'Player Props', 'player', true, false);

update public.bet_markets set unsupported_reason = 'Requires a separately trained half-time goal model.'
  where market_key = 'first_half';
update public.bet_markets set unsupported_reason = 'Requires corner-specific count data and a dedicated model.'
  where market_key = 'corners';
update public.bet_markets set unsupported_reason = 'Requires referee and disciplinary data.'
  where market_key = 'cards';
update public.bet_markets set unsupported_reason = 'Requires player minutes, role and starting probability data.'
  where market_key = 'player_props';

create table public.odds_snapshots (
  id uuid primary key default gen_random_uuid(),
  fixture_id uuid not null references public.fixtures(id) on delete cascade,
  bookmaker_id uuid not null references public.bookmakers(id) on delete cascade,
  market_id uuid not null references public.bet_markets(id) on delete cascade,
  selection_key text not null,
  line numeric,
  odds_decimal numeric not null check (odds_decimal > 1),
  source text not null,
  captured_at timestamptz not null default now(),
  is_verified boolean not null default false,
  is_suspended boolean not null default false,
  raw_data jsonb not null default '{}'::jsonb
);

create index odds_fixture_market_idx on public.odds_snapshots (fixture_id, market_id, captured_at desc);
create unique index odds_snapshots_dedupe_idx
  on public.odds_snapshots (fixture_id, bookmaker_id, market_id, selection_key, coalesce(line, -999), captured_at);

-- Market probabilities derived from a price set, with the overround removed.
create table public.market_probabilities (
  id uuid primary key default gen_random_uuid(),
  fixture_id uuid not null references public.fixtures(id) on delete cascade,
  market_id uuid not null references public.bet_markets(id) on delete cascade,
  selection_key text not null,
  line numeric,
  bookmaker_id uuid references public.bookmakers(id) on delete cascade,
  raw_implied_probability numeric not null check (raw_implied_probability >= 0 and raw_implied_probability <= 1),
  fair_probability numeric not null check (fair_probability >= 0 and fair_probability <= 1),
  overround numeric,
  captured_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- D. AI and prediction
-- ---------------------------------------------------------------------------
create table public.prediction_models (
  id uuid primary key default gen_random_uuid(),
  model_name text not null,
  version text not null,
  algorithm text not null,
  configuration jsonb not null default '{}'::jsonb,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  unique (model_name, version)
);

-- One row per prediction run so a cron that fires twice cannot duplicate predictions.
create table public.prediction_runs (
  id uuid primary key default gen_random_uuid(),
  model_id uuid not null references public.prediction_models(id) on delete cascade,
  competition_id uuid references public.competitions(id) on delete set null,
  as_of timestamptz not null,
  idempotency_key text not null unique,
  fixtures_evaluated integer not null default 0,
  notes text,
  created_at timestamptz not null default now()
);

create table public.predictions (
  id uuid primary key default gen_random_uuid(),
  prediction_run_id uuid not null references public.prediction_runs(id) on delete cascade,
  fixture_id uuid not null references public.fixtures(id) on delete cascade,
  model_id uuid not null references public.prediction_models(id) on delete cascade,
  market_id uuid not null references public.bet_markets(id) on delete cascade,
  selection_key text not null,
  line numeric,
  probability numeric not null check (probability >= 0 and probability <= 1),
  model_probability numeric not null check (model_probability >= 0 and model_probability <= 1),
  fair_odds numeric,
  expected_value numeric,
  edge numeric,
  model_confidence text,
  confidence_score numeric check (confidence_score >= 0 and confidence_score <= 1),
  data_quality_score numeric check (data_quality_score >= 0 and data_quality_score <= 1),
  status public.recommendation_status not null default 'NEUTRAL',
  data_cutoff_at timestamptz not null,
  feature_snapshot jsonb not null default '{}'::jsonb,
  generated_at timestamptz not null default now()
);

-- Predictions are immutable: a re-run writes a new row, never an update.
create unique index predictions_dedupe_idx
  on public.predictions (
    prediction_run_id,
    fixture_id,
    market_id,
    selection_key,
    (coalesce(line, -999))
  );

create index predictions_fixture_idx on public.predictions (fixture_id, generated_at desc);
create index predictions_status_idx on public.predictions (status, expected_value desc);

-- Explicit settlement table so a push or a void is representable, unlike the initial sketch.
create table public.prediction_settlements (
  id uuid primary key default gen_random_uuid(),
  prediction_id uuid not null unique references public.predictions(id) on delete cascade,
  fixture_result_revision_id uuid references public.fixture_result_revisions(id) on delete set null,
  result public.settlement_result not null default 'pending',
  settled_odds numeric,
  stake numeric,
  returned numeric,
  settled_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.analysis_reports (
  id uuid primary key default gen_random_uuid(),
  fixture_id uuid references public.fixtures(id) on delete cascade,
  prediction_run_id uuid references public.prediction_runs(id) on delete set null,
  source text not null check (source in ('groq', 'template')),
  model text,
  summary text,
  payload jsonb not null default '{}'::jsonb,
  rejected_selections jsonb not null default '[]'::jsonb,
  prompt_tokens integer,
  completion_tokens integer,
  latency_ms integer,
  created_at timestamptz not null default now()
);

create table public.model_evaluations (
  id uuid primary key default gen_random_uuid(),
  prediction_id uuid not null references public.predictions(id) on delete cascade,
  actual_outcome text,
  settlement public.settlement_result not null default 'pending',
  predicted_probability numeric not null check (predicted_probability >= 0 and predicted_probability <= 1),
  brier_score numeric,
  log_loss numeric,
  evaluated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- E. User operations and jobs
-- ---------------------------------------------------------------------------
create table public.uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null,
  file_name text,
  file_type text,
  byte_size bigint,
  extraction_status public.extraction_status not null default 'pending',
  extracted_text text,
  created_at timestamptz not null default now()
);

create index uploads_user_idx on public.uploads (user_id, created_at desc);

create table public.imported_matches (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid references public.uploads(id) on delete set null,
  user_id uuid not null references auth.users(id) on delete cascade,
  raw_input text not null,
  parsed_data jsonb not null default '{}'::jsonb,
  fixture_id uuid references public.fixtures(id) on delete set null,
  match_status text not null default 'unmatched' check (match_status in ('matched', 'ambiguous', 'unmatched')),
  created_at timestamptz not null default now()
);

create table public.analysis_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  job_type text not null,
  status public.job_status not null default 'queued',
  payload jsonb not null default '{}'::jsonb,
  result jsonb,
  idempotency_key text not null unique,
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  locked_at timestamptz,
  locked_by text,
  error_message text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index analysis_jobs_poll_idx on public.analysis_jobs (status, created_at) where status = 'queued';

create table public.job_runs (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.analysis_jobs(id) on delete cascade,
  attempt integer not null,
  status public.job_status not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  error_message text
);

create table public.bet_slips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text,
  combined_odds numeric,
  estimated_probability numeric,
  expected_value numeric,
  is_correlated boolean not null default false,
  status text not null default 'draft',
  created_at timestamptz not null default now()
);

create table public.bet_selections (
  id uuid primary key default gen_random_uuid(),
  slip_id uuid not null references public.bet_slips(id) on delete cascade,
  fixture_id uuid not null references public.fixtures(id) on delete cascade,
  prediction_id uuid references public.predictions(id) on delete set null,
  market_id uuid references public.bet_markets(id) on delete set null,
  market_key text not null,
  selection_key text not null,
  line numeric,
  odds_at_creation numeric,
  result public.settlement_result not null default 'pending'
);

-- ---------------------------------------------------------------------------
-- F. System administration
-- ---------------------------------------------------------------------------
create table public.api_sources (
  id uuid primary key default gen_random_uuid(),
  provider text not null unique,
  purpose text not null check (purpose in ('football', 'odds', 'ai', 'ocr')),
  is_enabled boolean not null default false,
  monthly_quota integer,
  notes text,
  created_at timestamptz not null default now()
);

create table public.api_usage_logs (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  endpoint text,
  requests_used integer not null default 1,
  response_status integer,
  latency_ms integer,
  created_at timestamptz not null default now()
);

create index api_usage_logs_provider_idx on public.api_usage_logs (provider, created_at desc);

create table public.system_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text,
  entity_id uuid,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Profile bootstrap
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
