create table if not exists public.beta_agent_drafts (
 id uuid primary key default gen_random_uuid(),
 owner_email text not null references public.app_beta_access(email),
 name text not null check(length(name) between 2 and 60),
 risk_profile text not null check(risk_profile in ('conservative','moderate','aggressive')),
 mandate text not null default '' check(length(mandate)<=6000),
 risk_rules jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists beta_agent_drafts_owner_idx on public.beta_agent_drafts(owner_email);
alter table public.beta_agent_drafts enable row level security;
