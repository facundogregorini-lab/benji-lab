create table if not exists public.training_ai_reviews (
 id uuid primary key default gen_random_uuid(),
 model text not null check(model in ('gpt-6.2-astra','gpt-6.2-sol')),
 protocol text not null,
 evidence_hash text not null,
 evidence jsonb not null,
 status text not null check(status in ('running','completed','failed')),
 reserved_usd numeric not null check(reserved_usd>=0),
 actual_cost_usd numeric check(actual_cost_usd>=0),
 response_id text,
 review jsonb,
 error text,
 started_at timestamptz not null default now(),
 finished_at timestamptz,
 unique(model,protocol,evidence_hash)
);
alter table public.training_ai_reviews enable row level security;
