alter table public.technical_agents add column if not exists mandate text not null default '' check(length(mandate)<=6000);
alter table public.technical_agents add column if not exists risk_profile text not null default 'moderate' check(risk_profile in ('conservative','moderate','aggressive'));
alter table public.technical_agents add column if not exists max_exposure numeric not null default 1 check(max_exposure between .01 and 1);
alter table public.technical_agents add column if not exists model text check(model in ('gpt-6.2-astra','gpt-6.2-sol'));
alter table public.technical_agents add column if not exists reasoning_effort text check(reasoning_effort in ('low','medium','high','xhigh','max'));
alter table public.technical_paper_books drop constraint if exists technical_paper_books_target_check;
alter table public.technical_paper_books alter column target type numeric;
alter table public.technical_paper_books add constraint technical_paper_books_target_range check(target between 0 and 1);
alter table public.technical_paper_books add column if not exists last_executed_decision_at timestamptz;
create table if not exists public.benchy_audits (
 id uuid primary key default gen_random_uuid(),
 audit_date date unique not null,
 created_at timestamptz not null default now(),
 finished_at timestamptz,
 status text not null default 'running' check(status in ('running','completed','partial','failed')),
 rubric_version text not null default 'benchy-v1',
 evidence jsonb not null,
 assessment jsonb,
 model text,
 cost_usd numeric not null default 0 check(cost_usd>=0),
 error text
);
alter table public.benchy_audits enable row level security;
