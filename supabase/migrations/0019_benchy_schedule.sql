alter table public.training_settings add column if not exists benchy_enabled boolean not null default true;
alter table public.training_settings add column if not exists benchy_frequency text not null default 'daily' check(benchy_frequency in ('daily','weekdays','weekly','monthly'));
alter table public.training_settings add column if not exists benchy_hour integer not null default 9 check(benchy_hour between 0 and 23);
alter table public.training_settings add column if not exists benchy_minute integer not null default 0 check(benchy_minute in (0,15,30,45));
alter table public.training_settings add column if not exists benchy_set_budget_usd numeric(8,2) not null default 1 check(benchy_set_budget_usd between 0 and 10);
alter table public.training_settings add column if not exists benchy_weekday integer not null default 1 check(benchy_weekday between 0 and 6);
alter table public.training_settings add column if not exists benchy_monthday integer not null default 1 check(benchy_monthday between 1 and 28);
