-- AI Alpha Lab — esquema inicial
-- Principios: append-only para el registro experimental, multi-participante desde el inicio,
-- todo dato externo con fuente y fecha, sin borrar ni reescribir decisiones históricas.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Utilidades: bloqueo de mutaciones en tablas append-only
-- ---------------------------------------------------------------------------
create or replace function public.forbid_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'La tabla % es append-only: % no permitido', tg_table_name, tg_op;
end $$;

-- ---------------------------------------------------------------------------
-- Experimento y participantes
-- ---------------------------------------------------------------------------
create table public.experiments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'draft' check (status in ('draft','active','paused','ended')),
  start_date date,                         -- primer día hábil del experimento (America/New_York)
  initial_capital numeric(18,2) not null default 10000 check (initial_capital > 0),
  benchmark_symbol text not null default 'SPY',
  base_currency text not null default 'USD',
  is_mock boolean not null default false,
  created_at timestamptz not null default now()
);

-- Cada cartera (IA o control pasivo) es un participante independiente.
-- Para sumar otro modelo en el futuro se agrega un participante nuevo: no se toca la historia.
create table public.participants (
  id uuid primary key default gen_random_uuid(),
  experiment_id uuid not null references public.experiments(id),
  slug text not null,
  kind text not null check (kind in ('ai_agent','passive_benchmark')),
  display_name text not null,
  provider text,                           -- 'openai' | null
  model text,                              -- identificador solicitado al crear
  benchmark_symbol text,                   -- para kind = passive_benchmark
  initial_capital numeric(18,2) not null,
  start_date date,
  created_at timestamptz not null default now(),
  unique (experiment_id, slug)
);

-- Configuración versionada (límites de riesgo, frecuencias, presupuesto, modelo).
-- Cada cambio crea una versión nueva; nunca se edita una versión existente.
create table public.settings_versions (
  id bigserial primary key,
  experiment_id uuid not null references public.experiments(id),
  version integer not null,
  config jsonb not null,
  changed_by text not null,
  reason text,
  created_at timestamptz not null default now(),
  unique (experiment_id, version)
);
create trigger settings_versions_append_only before update or delete on public.settings_versions
  for each row execute function public.forbid_mutation();

create table public.methodology_changes (
  id bigserial primary key,
  experiment_id uuid not null references public.experiments(id),
  changed_at timestamptz not null default now(),
  category text not null,                  -- 'settings' | 'prompt' | 'model' | 'universe' | 'code' | 'other'
  description text not null,
  before jsonb,
  after jsonb,
  actor text not null
);
create trigger methodology_changes_append_only before update or delete on public.methodology_changes
  for each row execute function public.forbid_mutation();

-- ---------------------------------------------------------------------------
-- Datos de mercado (caché con fuente y fecha)
-- ---------------------------------------------------------------------------
create table public.universe_snapshots (
  id bigserial primary key,
  as_of date not null,                     -- fecha declarada por la fuente
  source text not null,
  source_urls jsonb not null,
  fetched_at timestamptz not null default now(),
  member_count integer not null,
  content_hash text not null,
  is_mock boolean not null default false,
  unique (as_of, content_hash)
);

create table public.universe_members (
  snapshot_id bigint not null references public.universe_snapshots(id),
  symbol text not null,                    -- formato Alpaca (p.ej. BRK.B)
  name text not null,
  sector text not null,                    -- sector GICS (derivado de los Select Sector SPDR)
  index_weight numeric(12,6),
  cusip text,
  primary key (snapshot_id, symbol)
);

create table public.price_bars (
  symbol text not null,
  date date not null,                      -- día de negociación (America/New_York)
  adjustment text not null check (adjustment in ('raw','all','dividend','split')),
  open numeric(18,6) not null,
  high numeric(18,6) not null,
  low numeric(18,6) not null,
  close numeric(18,6) not null,
  volume numeric(24,2),
  vwap numeric(18,6),
  feed text not null,
  source text not null default 'alpaca',
  fetched_at timestamptz not null default now(),
  is_mock boolean not null default false,
  primary key (symbol, date, adjustment)
);
create index price_bars_date_idx on public.price_bars (date);

create table public.company_identifiers (
  symbol text primary key,
  cik text not null,
  sec_name text,
  source text not null default 'sec_company_tickers',
  updated_at timestamptz not null default now()
);

-- Historial de extracciones de fundamentales (cada refresco es una fila nueva).
create table public.fundamentals (
  id bigserial primary key,
  symbol text not null,
  cik text not null,
  fetched_at timestamptz not null default now(),
  latest_filed date,                       -- fecha de presentación más reciente usada
  latest_period_end date,
  data jsonb not null,                     -- series y métricas derivadas (con filed/end por dato)
  source_url text not null,
  is_mock boolean not null default false
);
create index fundamentals_symbol_idx on public.fundamentals (symbol, fetched_at desc);

create table public.news_items (
  id text primary key,                     -- id de Alpaca
  symbols text[] not null default '{}',
  headline text not null,
  summary text,
  source text,
  url text,
  published_at timestamptz not null,
  fetched_at timestamptz not null default now()
);
create index news_items_published_idx on public.news_items (published_at desc);
create index news_items_symbols_idx on public.news_items using gin (symbols);

create table public.macro_observations (
  series_id text not null,
  date date not null,
  value numeric,
  source text not null default 'fred',
  realtime_start date,
  fetched_at timestamptz not null default now(),
  primary key (series_id, date)
);

-- Caché genérica (p.ej. company_tickers.json, calendario).
create table public.data_cache (
  key text primary key,
  value jsonb not null,
  source text not null,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz
);

-- ---------------------------------------------------------------------------
-- Registro experimental: análisis, decisiones, riesgo, órdenes
-- ---------------------------------------------------------------------------
create table public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  experiment_id uuid not null references public.experiments(id),
  participant_id uuid not null references public.participants(id),
  run_type text not null check (run_type in ('daily','weekly','monthly','manual')),
  trading_date date not null,
  status text not null default 'running' check (status in ('running','succeeded','failed','skipped')),
  is_mock boolean not null default false,
  dry_run boolean not null default true,
  model_requested text not null,
  model_resolved text,                     -- campo `model` devuelto por la API
  prompt_version text not null,
  agent_config jsonb not null,
  settings_version integer not null,
  input_snapshot jsonb,                    -- información disponible antes de decidir
  input_hash text,
  data_cutoff timestamptz,                 -- ningún dato posterior puede entrar al análisis
  output jsonb,
  output_valid boolean,
  validation_errors jsonb,
  tool_calls jsonb not null default '[]'::jsonb,
  response_ids text[] not null default '{}',
  input_tokens integer not null default 0,
  cached_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  output_tokens integer not null default 0,
  reasoning_tokens integer not null default 0,
  cost_usd numeric(12,6) not null default 0,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  error text,
  skip_reason text
);
-- Un único análisis programado por participante, tipo y día (los manuales pueden repetirse).
create unique index agent_runs_unique_scheduled on public.agent_runs (participant_id, run_type, trading_date, dry_run)
  where run_type <> 'manual' and status <> 'failed';
create index agent_runs_date_idx on public.agent_runs (trading_date desc);

-- Un run cerrado no puede modificarse ni borrarse.
create or replace function public.agent_runs_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'agent_runs es append-only';
  end if;
  if old.status <> 'running' then
    raise exception 'agent_run % ya está cerrado (%); no se puede reescribir', old.id, old.status;
  end if;
  return new;
end $$;
create trigger agent_runs_guard before update or delete on public.agent_runs
  for each row execute function public.agent_runs_guard();

create table public.decisions (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.agent_runs(id),
  participant_id uuid not null references public.participants(id),
  created_at timestamptz not null default now(),
  trading_date date not null,
  symbol text not null,
  action text not null check (action in ('buy','sell','hold')),
  target_weight numeric(8,6) not null check (target_weight >= 0 and target_weight <= 1),
  current_weight numeric(8,6),
  reference_price numeric(18,6),
  reference_price_as_of timestamptz,
  thesis text not null,
  intrinsic_value_low numeric(18,4),
  intrinsic_value_high numeric(18,4),
  valuation_method text,
  uncertainty text not null check (uncertainty in ('low','medium','high','very_high')),
  conviction numeric(4,3),
  risks jsonb not null,
  horizon text not null,
  invalidation_conditions jsonb not null,
  sources jsonb not null,
  extraordinary boolean not null default false,
  extraordinary_reason text,
  is_mock boolean not null default false,
  dry_run boolean not null default true
);
create index decisions_participant_idx on public.decisions (participant_id, created_at desc);
create index decisions_symbol_idx on public.decisions (symbol, created_at desc);
create trigger decisions_append_only before update or delete on public.decisions
  for each row execute function public.forbid_mutation();

create table public.risk_evaluations (
  id uuid primary key default gen_random_uuid(),
  decision_id uuid not null references public.decisions(id),
  run_id uuid not null references public.agent_runs(id),
  evaluated_at timestamptz not null default now(),
  settings_version integer not null,
  approved boolean not null,
  side text check (side in ('buy','sell')),
  proposed_notional numeric(18,2),
  approved_notional numeric(18,2),
  approved_qty numeric(20,9),
  reasons jsonb not null default '[]'::jsonb,   -- motivos de rechazo (códigos + detalle)
  checks jsonb not null default '{}'::jsonb      -- valores evaluados
);
create unique index risk_evaluations_decision_uniq on public.risk_evaluations (decision_id);
create trigger risk_evaluations_append_only before update or delete on public.risk_evaluations
  for each row execute function public.forbid_mutation();

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  experiment_id uuid not null references public.experiments(id),
  participant_id uuid not null references public.participants(id),
  decision_id uuid references public.decisions(id),
  risk_evaluation_id uuid references public.risk_evaluations(id),
  client_order_id text not null unique,     -- determinístico: evita duplicados
  broker text not null check (broker in ('alpaca_paper','dry_run','virtual_benchmark')),
  broker_order_id text,
  symbol text not null,
  side text not null check (side in ('buy','sell')),
  notional numeric(18,2),
  qty numeric(20,9),
  order_type text not null default 'market',
  time_in_force text not null default 'day',
  status text not null default 'pending'
    check (status in ('pending','submitted','accepted','partially_filled','filled','canceled','expired','rejected','failed','dry_run')),
  reference_price numeric(18,6),
  filled_qty numeric(20,9) not null default 0,
  filled_avg_price numeric(18,6),
  filled_at timestamptz,
  slippage_bps numeric(10,3),
  commission numeric(18,6) not null default 0,
  submitted_at timestamptz,
  raw jsonb,
  error text,
  is_mock boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (notional is not null or qty is not null)
);
create index orders_participant_idx on public.orders (participant_id, created_at desc);
create index orders_status_idx on public.orders (status);

create table public.order_events (
  id bigserial primary key,
  order_id uuid not null references public.orders(id),
  at timestamptz not null default now(),
  status text not null,
  payload jsonb
);
create trigger order_events_append_only before update or delete on public.order_events
  for each row execute function public.forbid_mutation();

-- ---------------------------------------------------------------------------
-- Contabilidad interna (fuente de verdad del capital experimental)
-- ---------------------------------------------------------------------------
create table public.ledger_entries (
  id bigserial primary key,
  participant_id uuid not null references public.participants(id),
  entry_type text not null check (entry_type in ('deposit','buy','sell','dividend','fee','adjustment')),
  symbol text,
  qty numeric(20,9),                       -- positivo compra, negativo venta
  price numeric(18,6),
  amount numeric(18,6) not null,           -- variación de efectivo (negativo = salida)
  occurred_at timestamptz not null,
  trade_date date not null,
  order_id uuid references public.orders(id),
  external_ref text not null,              -- idempotencia (id de fill, de actividad, etc.)
  note text,
  is_mock boolean not null default false,
  created_at timestamptz not null default now(),
  unique (participant_id, external_ref)
);
create index ledger_participant_idx on public.ledger_entries (participant_id, occurred_at);
create trigger ledger_append_only before update or delete on public.ledger_entries
  for each row execute function public.forbid_mutation();

create table public.portfolio_snapshots (
  participant_id uuid not null references public.participants(id),
  date date not null,
  total_value numeric(18,6) not null,
  cash numeric(18,6) not null,
  positions_value numeric(18,6) not null,
  positions jsonb not null,
  realized_pl numeric(18,6) not null default 0,
  unrealized_pl numeric(18,6) not null default 0,
  dividends_cum numeric(18,6) not null default 0,
  fees_cum numeric(18,6) not null default 0,
  ai_cost_cum numeric(18,6) not null default 0,
  daily_return numeric(14,10),
  prices_as_of date not null,
  price_source text not null,
  is_mock boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (participant_id, date)
);

create table public.reconciliations (
  id bigserial primary key,
  participant_id uuid not null references public.participants(id),
  at timestamptz not null default now(),
  status text not null check (status in ('ok','mismatch','skipped','error')),
  diffs jsonb not null default '[]'::jsonb,
  broker_snapshot jsonb
);

-- ---------------------------------------------------------------------------
-- Diario de investigación, costos, informes, jobs, errores
-- ---------------------------------------------------------------------------
create table public.thesis_reviews (
  id bigserial primary key,
  run_id uuid not null references public.agent_runs(id),
  participant_id uuid not null references public.participants(id),
  decision_id uuid references public.decisions(id),
  symbol text not null,
  verdict text not null check (verdict in ('confirmed','partially_confirmed','refuted','too_early','inconclusive')),
  explanation text not null,
  factors jsonb not null default '[]'::jsonb,
  lesson text,
  created_at timestamptz not null default now()
);
create trigger thesis_reviews_append_only before update or delete on public.thesis_reviews
  for each row execute function public.forbid_mutation();

create table public.ai_usage (
  id bigserial primary key,
  run_id uuid references public.agent_runs(id),
  participant_id uuid references public.participants(id),
  occurred_at timestamptz not null default now(),
  provider text not null default 'openai',
  model text not null,
  response_id text unique,
  input_tokens integer not null,
  cached_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  output_tokens integer not null,
  reasoning_tokens integer not null default 0,
  cost_usd numeric(12,6) not null,
  pricing jsonb not null,
  is_mock boolean not null default false
);
create index ai_usage_time_idx on public.ai_usage (occurred_at);

create table public.reports (
  id bigserial primary key,
  experiment_id uuid not null references public.experiments(id),
  kind text not null check (kind in ('monthly')),
  period text not null,                    -- 'YYYY-MM'
  content jsonb not null,
  created_at timestamptz not null default now(),
  unique (experiment_id, kind, period)
);

create table public.job_runs (
  id bigserial primary key,
  job text not null,
  run_key text not null,                   -- p.ej. '2026-12-09' → evita ejecuciones duplicadas
  status text not null default 'running' check (status in ('running','succeeded','failed','skipped')),
  trigger text not null default 'cron',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  details jsonb,
  error text,
  unique (job, run_key)
);

create table public.error_logs (
  id bigserial primary key,
  at timestamptz not null default now(),
  source text not null,
  message text not null,
  context jsonb
);

create table public.app_admins (
  email text primary key,
  created_at timestamptz not null default now()
);

create table public.schema_migrations (
  version text primary key,
  applied_at timestamptz not null default now()
);
