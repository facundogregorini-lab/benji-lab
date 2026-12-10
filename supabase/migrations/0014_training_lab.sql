create table if not exists public.training_settings (
 id boolean primary key default true check(id),
 enabled boolean not null default true,
 initial_ai_budget_usd numeric not null default 15 check(initial_ai_budget_usd between 0 and 15),
 monthly_ai_budget_usd numeric not null default 10 check(monthly_ai_budget_usd between 0 and 10),
 updated_at timestamptz not null default now()
);
insert into public.training_settings(id) values(true) on conflict do nothing;
create table if not exists public.training_runs (
 id uuid primary key default gen_random_uuid(),
 kind text not null check(kind in ('ed_statistical','john_daily','john_hourly','fundamental','hybrid')),
 protocol text not null,
 data_cutoff date not null,
 status text not null check(status in ('running','completed','failed')),
 started_at timestamptz not null default now(),
 finished_at timestamptz,
 result jsonb,
 error text,
 ai_cost_usd numeric not null default 0 check(ai_cost_usd>=0),
 unique(kind,protocol,data_cutoff)
);
alter table public.training_settings enable row level security;
alter table public.training_runs enable row level security;
create table if not exists public.training_learnings (
 id uuid primary key default gen_random_uuid(),
 run_id uuid not null references public.training_runs(id),
 finding text not null,
 evidence jsonb not null,
 status text not null default 'candidate' check(status in ('candidate','rejected','reviewed')),
 created_at timestamptz not null default now(),
 unique(run_id,finding)
);
alter table public.training_learnings enable row level security;
