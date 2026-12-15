import "server-only";
import { sql } from "@/lib/db";
import { flags } from "@/lib/env";
import { experimentConfigSchema, type ExperimentConfig } from "@/lib/experiment/config";
import type { LedgerEntry } from "@/lib/portfolio/ledger";

export interface Experiment {
  id: string;
  name: string;
  status: "draft" | "active" | "paused" | "ended";
  start_date: string | null;
  initial_capital: number;
  benchmark_symbol: string;
  is_mock: boolean;
  created_at: string;
}

export interface Participant {
  id: string;
  experiment_id: string;
  slug: string;
  kind: "ai_agent" | "passive_benchmark" | "human";
  display_name: string;
  provider: string | null;
  model: string | null;
  benchmark_symbol: string | null;
  initial_capital: number;
  start_date: string | null;
  color_slot: number | null;
  active: boolean;
}

export async function getCurrentExperiment(): Promise<Experiment | null> {
  const rows = await sql()<Experiment[]>`
    select * from experiments where status in ('active','paused','draft') order by created_at desc limit 1`;
  return rows[0] ?? null;
}

export async function getParticipants(experimentId: string): Promise<Participant[]> {
  return sql()<Participant[]>`select * from participants where experiment_id = ${experimentId} order by kind, created_at`;
}

export async function getConfig(experimentId: string): Promise<{ version: number; config: ExperimentConfig; created_at: string }> {
  const rows = await sql()<{ version: number; config: unknown; created_at: string }[]>`
    select version, config, created_at from settings_versions where experiment_id = ${experimentId}
    order by version desc limit 1`;
  if (!rows[0]) throw new Error("El experimento no tiene configuración");
  return { version: rows[0].version, config: experimentConfigSchema.parse(rows[0].config), created_at: rows[0].created_at };
}

function diff(before: Record<string, unknown>, after: Record<string, unknown>, prefix = ""): string[] {
  const out: string[] = [];
  for (const k of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) {
    const a = before?.[k];
    const b = after?.[k];
    if (a && b && typeof a === "object" && typeof b === "object") out.push(...diff(a as never, b as never, `${prefix}${k}.`));
    else if (JSON.stringify(a) !== JSON.stringify(b)) out.push(`${prefix}${k}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`);
  }
  return out;
}

export async function saveConfig(experimentId: string, next: ExperimentConfig, actor: string, reason: string, expectedVersion?:number) {
  const parsed = experimentConfigSchema.parse(next);
  return sql().begin(async (tx) => {
    const cur = await tx<{ version: number; config: ExperimentConfig }[]>`
      select version, config from settings_versions where experiment_id = ${experimentId}
      order by version desc limit 1 for update`;
    if(expectedVersion!=null&&cur[0]?.version!==expectedVersion)throw Error("La configuración cambió; actualizá la página y reintentá");
    const version = (cur[0]?.version ?? 0) + 1;
    const changes = cur[0] ? diff(cur[0].config as never, parsed as never) : ["configuración inicial"];
    if (cur[0] && changes.length === 0) return { version: cur[0].version, changes };
    await tx`insert into settings_versions (experiment_id, version, config, changed_by, reason)
      values (${experimentId}, ${version}, ${tx.json(parsed as never)}, ${actor}, ${reason})`;
    await tx`insert into methodology_changes (experiment_id, category, description, before, after, actor)
      values (${experimentId}, 'settings', ${`v${version}: ${changes.join("; ")}`.slice(0, 4000)},
        ${tx.json((cur[0]?.config ?? null) as never)}, ${tx.json(parsed as never)}, ${actor})`;
    return { version, changes };
  });
}

export async function logMethodologyChange(experimentId: string, category: string, description: string, actor: string, before?: unknown, after?: unknown) {
  await sql()`insert into methodology_changes (experiment_id, category, description, before, after, actor)
    values (${experimentId}, ${category}, ${description}, ${sql().json((before ?? null) as never)}, ${sql().json((after ?? null) as never)}, ${actor})`;
}

// ---------------------------------------------------------------- universo

export interface UniverseRow {
  symbol: string;
  name: string;
  sector: string;
  index_weight: number | null;
}

export async function getLatestUniverse(asOf?: string): Promise<{ snapshotId: number; asOf: string; isMock: boolean; members: UniverseRow[] } | null> {
  const snap = await sql()<{ id: number; as_of: string; is_mock: boolean }[]>`
    select id, as_of, is_mock from universe_snapshots where is_mock = ${!flags.hasAlpaca() && flags.mocksAllowed()} ${asOf ? sql()`and as_of <= ${asOf}` : sql()``} order by as_of desc, id desc limit 1`;
  if (!snap[0]) return null;
  const members = await sql()<UniverseRow[]>`
    select symbol, name, sector, index_weight from universe_members where snapshot_id = ${snap[0].id} order by symbol`;
  return { snapshotId: snap[0].id, asOf: snap[0].as_of, isMock: snap[0].is_mock, members };
}

// ---------------------------------------------------------------- precios

export interface BarRow {
  symbol: string;
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

export async function getBars(symbols: string[], from: string, to: string, adjustment: "raw" | "all" = "raw"): Promise<BarRow[]> {
  if (!symbols.length) return [];
  return sql()<BarRow[]>`
    select symbol, date, open, high, low, close, volume from price_bars
    where symbol = any(${symbols}) and adjustment = ${adjustment} and date between ${from} and ${to} and is_mock = ${!flags.hasAlpaca() && flags.mocksAllowed()}
    order by symbol, date`;
}

/** Último cierre disponible por símbolo en o antes de `asOf` (sin look-ahead). */
export async function getCloses(symbols: string[], asOf: string, adjustment: "raw" | "all" = "raw"): Promise<Map<string, { close: number; date: string }>> {
  if (!symbols.length) return new Map();
  const rows = await sql()<{ symbol: string; close: number; date: string }[]>`
    select distinct on (symbol) symbol, close, date from price_bars
    where symbol = any(${symbols}) and adjustment = ${adjustment} and date <= ${asOf} and is_mock = ${!flags.hasAlpaca() && flags.mocksAllowed()}
    order by symbol, date desc`;
  return new Map(rows.map((r) => [r.symbol, { close: r.close, date: r.date }]));
}

export async function lastBarDate(adjustment: "raw" | "all" = "raw"): Promise<string | null> {
  const r = await sql()<{ d: string | null }[]>`select max(date) as d from price_bars where adjustment = ${adjustment} and is_mock = ${!flags.hasAlpaca() && flags.mocksAllowed()}`;
  return r[0]?.d ?? null;
}

// ---------------------------------------------------------------- fundamentales

export async function getLatestFundamentals(symbols: string[], asOf?: string) {
  if (!symbols.length) return new Map<string, { data: unknown; fetched_at: string; latest_filed: string | null; source_url: string }>();
  const rows = await sql()<{ symbol: string; data: unknown; fetched_at: string; latest_filed: string | null; source_url: string }[]>`
    select distinct on (symbol) symbol, data, fetched_at, latest_filed, source_url from fundamentals
    where symbol = any(${symbols}) ${asOf ? sql()`and latest_filed <= ${asOf}` : sql()``} order by symbol, fetched_at desc`;
  return new Map(rows.map((r) => [r.symbol, r]));
}

// ---------------------------------------------------------------- ledger y cartera

export async function getLedger(participantId: string, upTo?: string): Promise<LedgerEntry[]> {
  return sql()<LedgerEntry[]>`
    select entry_type, symbol, qty, price, amount, occurred_at::text as occurred_at from ledger_entries
    where participant_id = ${participantId} ${upTo ? sql()`and trade_date <= ${upTo}` : sql()``}
    order by occurred_at, id`;
}

export async function getSnapshots(participantId: string) {
  return sql()<{ date: string; total_value: number; cash: number; positions_value: number; daily_return: number | null; ai_cost_cum: number; realized_pl: number; unrealized_pl: number; dividends_cum: number; fees_cum: number; positions: unknown; is_mock: boolean }[]>`
    select date, total_value, cash, positions_value, daily_return, ai_cost_cum, realized_pl, unrealized_pl,
      dividends_cum, fees_cum, positions, is_mock
    from portfolio_snapshots where participant_id = ${participantId} order by date`;
}

// ---------------------------------------------------------------- costos IA

export async function aiCostForMonth(month: string,participantId?:string): Promise<number> {
  // One snapshot so a reservation moving to actual usage cannot be missed between reads.
  const [row]=await sql()<{c:number}[]>`select (
    coalesce((select sum(cost_usd) from ai_usage where to_char(occurred_at at time zone 'America/New_York','YYYY-MM')=${month} and not is_mock ${participantId?sql()`and participant_id=${participantId}`:sql()``}),0)
    +coalesce((select sum((r.value->>'amount')::numeric) from data_cache r where r.source='ai-budget-reservation-v1' and r.value->>'month'=${month} ${participantId?sql()`and r.value->>'participantId'=${participantId}`:sql()``} and not exists(select 1 from ai_usage u where u.response_id=r.value->>'responseId')),0)
    ${participantId?sql()``:sql()`
    +coalesce((select sum(cost_usd) from technical_runs where to_char(created_at at time zone 'America/New_York','YYYY-MM')=${month}),0)
    +coalesce((select sum(cost_usd) from benchy_audits where to_char(audit_date,'YYYY-MM')=${month}),0)
    +coalesce((select sum(cost_usd) from ed_runs where to_char(session_date,'YYYY-MM')=${month}),0)
    +coalesce((select sum(ai_cost_usd) from training_runs where to_char(started_at at time zone 'America/New_York','YYYY-MM')=${month}),0)
    +coalesce((select sum(greatest(coalesce(actual_cost_usd,0),reserved_usd)) from training_ai_reviews where to_char(started_at at time zone 'America/New_York','YYYY-MM')=${month}),0)`}
  )::float8 c`;
  return Number(row?.c??0);
}

export async function aiCostTotal(participantId: string, upTo?: string): Promise<number> {
  const r = await sql()<{ c: number | null }[]>`
    select coalesce(sum(u.cost_usd), 0) as c from ai_usage u join agent_runs r on r.id=u.run_id where u.participant_id = ${participantId} and not u.is_mock and not r.dry_run
    ${upTo ? sql()`and (u.occurred_at at time zone 'America/New_York')::date <= ${upTo}` : sql()``}`;
  return Number(r[0]?.c ?? 0);
}
