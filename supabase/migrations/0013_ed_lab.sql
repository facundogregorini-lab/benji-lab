create table if not exists public.ed_settings (
 id boolean primary key default true check(id),
 enabled boolean not null default true,
 monthly_cap_usd numeric not null default 12 check(monthly_cap_usd between 0 and 12),
 daily_cap_usd numeric not null default 0.60 check(daily_cap_usd between 0 and 0.60),
 updated_at timestamptz not null default now()
);
insert into public.ed_settings(id) values(true) on conflict do nothing;
create table if not exists public.ed_sessions (
 session_date date primary key,
 cutoff_date date not null check(cutoff_date<session_date),
 protocol text not null,
 snapshot jsonb not null,
 input_hash text not null,
 created_at timestamptz not null default now()
);
create table if not exists public.ed_runs (
 id uuid primary key default gen_random_uuid(),
 session_date date not null references public.ed_sessions(session_date),
 model_requested text not null,
 model_resolved text,
 status text not null default 'running' check(status in ('running','completed','failed','skipped')),
 started_at timestamptz not null default now(),
 finished_at timestamptz,
 cost_usd numeric not null default 0 check(cost_usd>=0),
 input_tokens integer,
 output_tokens integer,
 response_id text,
 error text,
 unique(session_date,model_requested)
);
create table if not exists public.ed_predictions (
 run_id uuid not null references public.ed_runs(id),
 symbol text not null,
 horizon integer not null check(horizon in (1,3,5)),
 probability numeric not null check(probability between 0 and 1),
 end_date date not null,
 asset_return numeric,
 benchmark_return numeric,
 actual_up boolean,
 scored_at timestamptz,
 primary key(run_id,symbol,horizon)
);
create index if not exists ed_predictions_maturity on public.ed_predictions(end_date) where scored_at is null;
alter table public.ed_settings enable row level security;
alter table public.ed_sessions enable row level security;
alter table public.ed_runs enable row level security;
alter table public.ed_predictions enable row level security;
