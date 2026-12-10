alter table public.orders drop constraint if exists orders_broker_check;
alter table public.orders add constraint orders_broker_check check(broker in ('alpaca_paper','dry_run','virtual_benchmark','internal_paper'));
alter table public.participants drop constraint if exists participants_broker_check;
alter table public.participants add constraint participants_broker_check check(broker in ('alpaca_paper','internal_paper'));
