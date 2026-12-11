-- Separate Benji's monthly allowance from Training Lab and Ed.
alter table public.training_settings add column if not exists benchy_monthly_budget_usd numeric not null default 35 check (benchy_monthly_budget_usd between 0 and 100);
update public.training_settings set benchy_set_budget_usd=2, benchy_monthly_budget_usd=35, updated_at=now() where id;
