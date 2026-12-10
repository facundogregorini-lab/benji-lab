create table if not exists public.training_history_chunks (
 dataset text not null,
 chunk_key text not null,
 source text not null,
 payload jsonb not null,
 observations integer not null check(observations>=0),
 fetched_at timestamptz not null default now(),
 primary key(dataset,chunk_key)
);
alter table public.training_history_chunks enable row level security;
create table if not exists public.training_history_tasks (
 dataset text not null,
 chunk_key text not null,
 status text not null check(status in ('pending','completed','failed')),
 attempts integer not null default 0,
 error text,
 updated_at timestamptz not null default now(),
 primary key(dataset,chunk_key)
);
alter table public.training_history_tasks enable row level security;
