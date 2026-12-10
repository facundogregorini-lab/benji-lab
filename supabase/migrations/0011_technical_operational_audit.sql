alter table public.technical_paper_fills add column if not exists price_evidence jsonb;
create table if not exists public.technical_cycle_events (
 id bigint generated always as identity primary key,
 cycle_id uuid not null,
 occurred_at timestamptz not null default now(),
 stage text not null check(stage in ('paper_before','analysis','paper_after')),
 agent_id text references public.technical_agents(id),
 status text not null check(status in ('ok','skipped','error')),
 detail jsonb not null
);
create index if not exists technical_cycle_events_at on public.technical_cycle_events(occurred_at desc);
alter table public.technical_cycle_events enable row level security;
