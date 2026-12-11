create table if not exists public.research_evidence (
 kind text not null check(kind in ('fundamental','hybrid','john_daily','john_hourly')),
 session_date date not null,
 source_key text not null,
 version_key text not null,
 nav numeric not null check(nav>0),
 market_nav numeric not null check(market_nav>0),
 evidence jsonb not null,
 captured_at timestamptz not null default now(),
 primary key(kind,session_date,source_key)
);
alter table public.research_evidence enable row level security;
create table if not exists public.research_hypotheses (
 id uuid primary key default gen_random_uuid(),
 audit_id uuid not null references public.benchy_audits(id),
 kind text not null check(kind in ('fundamental','hybrid','john_daily','john_hourly')),
 protocol text not null default 'allocation-sleeve-v1',
 allocation_pct integer not null check(allocation_pct between 50 and 95 and allocation_pct%5=0),
 rationale text not null,
 status text not null default 'registered' check(status in ('registered','historical','shadow','blocked','rejected','review_ready','reviewed')),
 source_key text,
 version_key text,
 historical jsonb,
 replay jsonb,
 prospective jsonb,
 reason text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(audit_id),
 unique(kind,protocol)
);
alter table public.research_hypotheses enable row level security;
