-- LeadsForceGen durable lead-discovery jobs (2026-12-17 master prompt).
-- OWNER-RUN in Supabase SQL Editor. Idempotent; creates new tables
-- only, deletes nothing. Until this runs, job planning/preview works
-- in code but durable execution is NOT claimed.
create table if not exists public.lead_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_email text not null,
  phase text not null default 'PLANNED',
  taxonomy_version text not null,
  geographies jsonb not null default '[]',
  categories jsonb not null default '[]',
  sources jsonb not null default '[]',
  max_records int not null check (max_records > 0 and max_records <= 100000),
  partition_count int not null default 0,
  records_collected int not null default 0,
  duplicates_removed int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.lead_job_steps (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.lead_jobs(id) on delete cascade,
  step_id text not null,
  idempotency_key text not null,
  geography text not null, category text not null, source text not null,
  status text not null default 'QUEUED',
  attempt int not null default 0,
  result_count int, error_category text, checkpoint jsonb,
  started_at timestamptz, finished_at timestamptz,
  unique (job_id, idempotency_key)
);
create index if not exists lead_job_steps_job_idx on public.lead_job_steps(job_id, status);
create table if not exists public.provider_health (
  id bigint generated always as identity primary key,
  provider text not null, endpoint text not null, check_type text not null,
  status text not null, http_status int, latency_ms int,
  error_category text, correlation_id text,
  checked_at timestamptz not null default now()
);
create index if not exists provider_health_provider_idx on public.provider_health(provider, checked_at desc);
alter table public.lead_jobs enable row level security;
alter table public.lead_job_steps enable row level security;
alter table public.provider_health enable row level security;
-- No anon/authenticated policies: service-role (server) only, same as
-- search_cache. Owner access goes through the admin API routes.
