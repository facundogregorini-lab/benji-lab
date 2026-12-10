create table if not exists public.technical_paper_books (
 strategy text primary key check(strategy in ('john','sma200','spy')),
 initial_cash numeric not null default 10000 check(initial_cash>0),
 cash numeric not null default 10000 check(cash>=0),
 shares numeric not null default 0 check(shares>=0),
 target integer not null default 0 check(target in (0,1)),
 decided_at timestamptz not null default now(),
 last_signal_at timestamptz,
 last_mark_at timestamptz,
 mark_price numeric check(mark_price>0),
 started_at timestamptz not null default now()
);
create table if not exists public.technical_paper_fills (
 id uuid primary key default gen_random_uuid(),
 strategy text not null references public.technical_paper_books(strategy),
 side text not null check(side in ('buy','sell')),
 decision_at timestamptz not null,
 filled_at timestamptz not null check(filled_at>=decision_at),
 price numeric not null check(price>0),
 shares numeric not null check(shares>0),
 fee numeric not null check(fee>=0),
 unique(strategy,decision_at,side)
);
create table if not exists public.technical_paper_marks (
 strategy text not null references public.technical_paper_books(strategy),
 bar_end timestamptz not null,
 value numeric not null check(value>=0),
 primary key(strategy,bar_end)
);
alter table public.technical_paper_books enable row level security;
alter table public.technical_paper_fills enable row level security;
alter table public.technical_paper_marks enable row level security;
insert into public.technical_paper_books(strategy,target) values ('john',0),('sma200',0),('spy',1) on conflict do nothing;
