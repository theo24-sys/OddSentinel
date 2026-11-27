-- ODDSINTEL — row level security
-- Rule of thumb: users own their submissions, published intelligence is read-only to
-- authenticated users, and only trusted backend processes write fixtures, odds and
-- predictions. The service-role key must never reach browser code.

alter table public.profiles enable row level security;
alter table public.countries enable row level security;
alter table public.competitions enable row level security;
alter table public.seasons enable row level security;
alter table public.teams enable row level security;
alter table public.venues enable row level security;
alter table public.fixtures enable row level security;
alter table public.provider_mappings enable row level security;
alter table public.fixture_result_revisions enable row level security;
alter table public.team_statistics enable row level security;
alter table public.fixture_statistics enable row level security;
alter table public.lineups enable row level security;
alter table public.team_news enable row level security;
alter table public.match_events enable row level security;
alter table public.bookmakers enable row level security;
alter table public.bet_markets enable row level security;
alter table public.odds_snapshots enable row level security;
alter table public.market_probabilities enable row level security;
alter table public.prediction_models enable row level security;
alter table public.prediction_runs enable row level security;
alter table public.predictions enable row level security;
alter table public.prediction_settlements enable row level security;
alter table public.analysis_reports enable row level security;
alter table public.model_evaluations enable row level security;
alter table public.uploads enable row level security;
alter table public.imported_matches enable row level security;
alter table public.analysis_jobs enable row level security;
alter table public.job_runs enable row level security;
alter table public.bet_slips enable row level security;
alter table public.bet_selections enable row level security;
alter table public.api_sources enable row level security;
alter table public.api_usage_logs enable row level security;
alter table public.system_settings enable row level security;
alter table public.audit_logs enable row level security;

-- Helper: admin check runs server-side against the profile role.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
  );
$$;

-- Profiles: a user reads and updates only their own row.
create policy profiles_select_own on public.profiles
  for select using (auth.uid() = id or public.is_admin());
create policy profiles_update_own on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- Reference data is readable to authenticated users, writable only by the backend.
create policy countries_read on public.countries for select to authenticated using (true);
create policy competitions_read on public.competitions for select to authenticated using (true);
create policy seasons_read on public.seasons for select to authenticated using (true);
create policy teams_read on public.teams for select to authenticated using (true);
create policy venues_read on public.venues for select to authenticated using (true);
create policy fixtures_read on public.fixtures for select to authenticated using (true);
create policy bookmakers_read on public.bookmakers for select to authenticated using (true);
create policy bet_markets_read on public.bet_markets for select to authenticated using (true);
create policy odds_read on public.odds_snapshots for select to authenticated using (true);
create policy market_probabilities_read on public.market_probabilities for select to authenticated using (true);
create policy team_statistics_read on public.team_statistics for select to authenticated using (true);
create policy fixture_statistics_read on public.fixture_statistics for select to authenticated using (true);
create policy lineups_read on public.lineups for select to authenticated using (true);
create policy team_news_read on public.team_news for select to authenticated using (true);
create policy match_events_read on public.match_events for select to authenticated using (true);

-- Published intelligence is readable, never writable by clients.
create policy prediction_models_read on public.prediction_models for select to authenticated using (true);
create policy prediction_runs_read on public.prediction_runs for select to authenticated using (true);
create policy predictions_read on public.predictions for select to authenticated using (true);
create policy settlements_read on public.prediction_settlements for select to authenticated using (true);
create policy analysis_reports_read on public.analysis_reports for select to authenticated using (true);
create policy model_evaluations_read on public.model_evaluations for select to authenticated using (true);

-- User-owned rows.
create policy uploads_select_own on public.uploads
  for select using (auth.uid() = user_id or public.is_admin());
create policy uploads_insert_own on public.uploads
  for insert with check (auth.uid() = user_id);
create policy uploads_delete_own on public.uploads
  for delete using (auth.uid() = user_id);

create policy imported_matches_select_own on public.imported_matches
  for select using (auth.uid() = user_id or public.is_admin());
create policy imported_matches_insert_own on public.imported_matches
  for insert with check (auth.uid() = user_id);

create policy analysis_jobs_select_own on public.analysis_jobs
  for select using (auth.uid() = user_id or public.is_admin());
create policy analysis_jobs_insert_own on public.analysis_jobs
  for insert with check (auth.uid() = user_id);

create policy bet_slips_all_own on public.bet_slips
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy bet_selections_all_own on public.bet_selections
  for all using (
    exists (select 1 from public.bet_slips s where s.id = slip_id and s.user_id = auth.uid())
  )
  with check (
    exists (select 1 from public.bet_slips s where s.id = slip_id and s.user_id = auth.uid())
  );

-- Optional OCR keys and system settings are admin-only.
create policy api_sources_admin on public.api_sources for all using (public.is_admin()) with check (public.is_admin());
create policy api_usage_logs_admin on public.api_usage_logs for select using (public.is_admin());
create policy system_settings_admin on public.system_settings for all using (public.is_admin()) with check (public.is_admin());
create policy audit_logs_admin on public.audit_logs for select using (public.is_admin());
create policy job_runs_admin on public.job_runs for select using (public.is_admin());
create policy fixture_result_revisions_read on public.fixture_result_revisions for select to authenticated using (true);
create policy provider_mappings_admin on public.provider_mappings for select using (public.is_admin());

-- Service-role (backend) bypasses RLS by design. All engine writes must come from a
-- server context that uses the service-role key or a security-definer function.
