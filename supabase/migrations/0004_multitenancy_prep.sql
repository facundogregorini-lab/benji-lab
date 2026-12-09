-- Preparación (sólo esquema) para futuras versiones con múltiples usuarios, carteras y mandatos.
-- En el MVP NADA de esto se usa todavía: todas las columnas nuevas son opcionales (NULL = modo
-- single-tenant actual) y no cambian el comportamiento. Ver HANDOFF.md → "Multiusuario".
--
-- Modelo previsto:
--   app_users (persona) 1─N mandates (reglas de inversión) 1─N participants (carteras)
--   experiments.owner_user_id separa experimentos por usuario; participants.broker/broker_account_ref
--   permiten que cada cartera opere en su propia cuenta paper (Alpaca hoy, Interactive Brokers después).

create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique,               -- auth.users.id de Supabase (sin FK: el esquema auth puede no existir en local)
  email text not null unique,
  display_name text,
  created_at timestamptz not null default now()
);

-- Mandato de inversión: universo, benchmark y límites propios. risk_overrides usa el mismo formato que
-- ExperimentConfig.risk; el motor de riesgo seguirá siendo el único que los aplica.
create table if not exists public.mandates (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid references public.app_users(id),
  name text not null,
  description text,
  universe text not null default 'sp500',
  benchmark_symbol text not null default 'SPY',
  base_currency text not null default 'USD',
  risk_overrides jsonb not null default '{}'::jsonb,
  allow_short boolean not null default false check (allow_short = false),       -- MVP: prohibido
  allow_leverage boolean not null default false check (allow_leverage = false), -- MVP: prohibido
  status text not null default 'draft' check (status in ('draft','active','archived')),
  created_at timestamptz not null default now()
);

alter table public.experiments  add column if not exists owner_user_id uuid references public.app_users(id);
alter table public.participants add column if not exists owner_user_id uuid references public.app_users(id);
alter table public.participants add column if not exists mandate_id uuid references public.mandates(id);
-- Broker por cartera (hoy todos usan el adaptador por defecto). Sólo identificadores de entornos paper.
alter table public.participants add column if not exists broker text not null default 'alpaca_paper'
  check (broker in ('alpaca_paper'));
alter table public.participants add column if not exists broker_account_ref text; -- alias, nunca credenciales

create index if not exists participants_owner_idx on public.participants (owner_user_id);
create index if not exists participants_mandate_idx on public.participants (mandate_id);
create index if not exists experiments_owner_idx on public.experiments (owner_user_id);

-- RLS: mismas reglas que el resto (sólo lectura para administradores; escritura sólo desde el servidor).
alter table public.app_users enable row level security;
alter table public.mandates enable row level security;
do $$
begin
  if exists (select 1 from pg_proc where proname = 'is_app_admin') then
    execute 'drop policy if exists admin_read on public.app_users';
    execute 'create policy admin_read on public.app_users for select to authenticated using (public.is_app_admin())';
    execute 'drop policy if exists admin_read on public.mandates';
    execute 'create policy admin_read on public.mandates for select to authenticated using (public.is_app_admin())';
  end if;
end $$;
