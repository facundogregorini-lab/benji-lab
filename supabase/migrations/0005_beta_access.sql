-- Beta access: independent of administrator membership. No guest execution is enabled.
create table if not exists public.app_beta_owner (
 singleton boolean primary key default true check(singleton),
 email text not null references public.app_admins(email)
);
insert into public.app_beta_owner(singleton,email)
select true,min(email) from public.app_admins having count(*)=1
on conflict(singleton) do nothing;
create table if not exists public.app_beta_access (
 email text primary key check(email=lower(trim(email)) and length(email)<=254),
 status text not null default 'pending' check(status in ('pending','approved','revoked')),
 allowed_model text not null default 'none' check(allowed_model in ('none','gpt-6.2-sol','gpt-6.2-astra')),
 monthly_limit_usd numeric(10,2) not null default 0 check(monthly_limit_usd between 0 and 100),
 max_run_usd numeric(10,2) not null default 0 check(max_run_usd between 0 and 5),
 max_runs_per_day integer not null default 0 check(max_runs_per_day between 0 and 5),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 approved_by text,
 last_login_at timestamptz,
 check(max_run_usd<=monthly_limit_usd)
);
create table if not exists public.app_beta_access_audit (
 id bigint generated always as identity primary key,
 email text not null, actor text not null, action text not null,
 policy jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
alter table public.app_beta_owner enable row level security;
alter table public.app_beta_access enable row level security;
alter table public.app_beta_access_audit enable row level security;
