-- Cached live provider feeds consumed by the server-side application store.
-- Access is restricted to the service-role key; browser clients cannot read snapshots.
create table public.live_dataset_snapshots (
  id text primary key check (id = 'current'),
  payload jsonb not null,
  provider_status jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.live_dataset_snapshots enable row level security;
