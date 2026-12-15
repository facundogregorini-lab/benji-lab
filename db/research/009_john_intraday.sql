-- Isolated research database only. Never apply to the operational database.
do $$ begin
 if not exists (select 1 from research.identity where singleton and project_id='proud-mode-49586991' and source_project_id='wild-dawn-17467669' and schema_version=1) then
  raise exception 'Wrong research target';
 end if;
end $$;
create table if not exists research.john_intraday_inputs(
 protocol text primary key, source text not null, dataset_hash text not null, payload text not null,
 sessions integer not null check (sessions=107), created_at timestamptz not null default now()
);
create table if not exists research.john_intraday_settings(
 singleton boolean primary key default true check(singleton),
 automatic boolean not null default false,
 interval_hours integer not null default 24 check(interval_hours in (24,48,168)),
 last_attempt timestamptz, updated_at timestamptz not null default now()
);
insert into research.john_intraday_settings(singleton) values(true) on conflict do nothing;
create table if not exists research.john_intraday_runs(
 generation integer primary key check(generation between 1 and 36),
 spec_id text not null unique, proposal jsonb not null,
 status text not null check(status in ('running','completed','failed')),
 result jsonb, error text, started_at timestamptz not null default now(), finished_at timestamptz,
 audit_status text not null default 'pending' check(audit_status in ('pending','running','completed','blocked','failed')),
 audit jsonb, next_proposal jsonb, audit_error text
);
