-- Competencia entre participantes: varios modelos de IA, una cartera manual del usuario y el control SPY.
-- Cada participante es independiente (su propio ledger y snapshots); agregar uno nuevo no altera la historia.

alter table public.participants drop constraint if exists participants_kind_check;
alter table public.participants add constraint participants_kind_check
  check (kind in ('ai_agent','passive_benchmark','human'));

-- Color fijo por participante (el color sigue a la entidad, nunca a su ranking).
alter table public.participants add column if not exists color_slot integer;
alter table public.participants add column if not exists active boolean not null default true;
alter table public.participants add column if not exists notes text;

-- Órdenes manuales del usuario: sin decisión de IA, con nota opcional.
alter table public.orders add column if not exists note text;
alter table public.orders add column if not exists origin text not null default 'agent' check (origin in ('agent','manual'));

update public.participants p set color_slot = sub.rn
from (
  select id, row_number() over (partition by experiment_id order by created_at) as rn
  from public.participants where kind <> 'passive_benchmark'
) sub
where p.id = sub.id and p.color_slot is null;

-- Las políticas RLS de lectura se aplican también a columnas nuevas (son por fila).
