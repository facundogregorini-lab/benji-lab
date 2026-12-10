create table if not exists public.technical_agents (
 id text primary key check(id ~ '^[a-z][a-z0-9-]{0,63}$' and id not in ('sma200','spy')),
 name text not null check(length(name) between 1 and 60),
 frequency text not null check(frequency in ('daily','hourly','15min')),
 monitoring_enabled boolean not null default true,
 ai_enabled boolean not null default true,
 monthly_limit_usd numeric not null default 15 check(monthly_limit_usd>=0),
 max_run_usd numeric not null default .75 check(max_run_usd>0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.technical_agents enable row level security;
insert into public.technical_agents(id,name,frequency,monitoring_enabled,ai_enabled,monthly_limit_usd,max_run_usd) select 'john','John Diario','daily',monitoring_enabled,ai_enabled,monthly_limit_usd,max_run_usd from public.technical_settings where singleton=true on conflict do nothing;
insert into public.technical_agents(id,name,frequency,monitoring_enabled,ai_enabled,monthly_limit_usd,max_run_usd) select 'aurora','John Intradiario','hourly',true,true,monthly_limit_usd,max_run_usd from public.technical_agents where id='john' on conflict do nothing;
alter table public.technical_runs add column if not exists agent_id text not null default 'john' references public.technical_agents(id);
alter table public.technical_runs drop constraint if exists technical_runs_frequency_bar_end_key;
create unique index if not exists technical_runs_agent_frequency_bar_end on public.technical_runs(agent_id,frequency,bar_end);
alter table public.technical_paper_books drop constraint if exists technical_paper_books_strategy_check;
insert into public.technical_paper_books(strategy,target) values ('aurora',0) on conflict do nothing;
