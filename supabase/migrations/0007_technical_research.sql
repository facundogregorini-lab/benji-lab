create table if not exists public.technical_settings (
 singleton boolean primary key default true check(singleton),
 frequency text not null default 'daily' check(frequency in ('daily','hourly','15min')),
 monitoring_enabled boolean not null default true,
 ai_enabled boolean not null default false,
 monthly_limit_usd numeric(10,2) not null default 15 check(monthly_limit_usd between 0 and 30),
 max_run_usd numeric(10,2) not null default 0.75 check(max_run_usd between 0.01 and 2.5),
 updated_at timestamptz not null default now(),
 check(max_run_usd<=monthly_limit_usd or not ai_enabled)
);
insert into public.technical_settings(singleton) values(true) on conflict do nothing;
create table if not exists public.technical_runs (
 id uuid primary key default gen_random_uuid(),
 frequency text not null check(frequency in ('daily','hourly','15min')),
 bar_end timestamptz not null,
 created_at timestamptz not null default now(),
 indicators jsonb not null,
 signal text not null check(signal in ('buy','sell','hold')),
 ai_status text not null default 'disabled',
 ai_decision jsonb,
 cost_usd numeric(12,6) not null default 0 check(cost_usd>=0),
 model text,
 unique(frequency,bar_end)
);
create table if not exists public.technical_backtests (
 id uuid primary key default gen_random_uuid(),
 created_at timestamptz not null default now(),
 result jsonb not null
);
create table if not exists public.technical_settings_audit (
 id bigint generated always as identity primary key,
 actor text not null,
 policy jsonb not null,
 created_at timestamptz not null default now()
);
alter table public.technical_settings enable row level security;
alter table public.technical_runs enable row level security;
alter table public.technical_backtests enable row level security;
alter table public.technical_settings_audit enable row level security;
