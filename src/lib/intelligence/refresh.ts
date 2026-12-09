import "server-only";
import { createHash } from "node:crypto";
import { sql } from "@/lib/db";
import { listActiveUsEquities } from "@/lib/integrations/alpaca/trading";
import { filterInvestableUniverse } from "./investable-universe";
import { flags } from "@/lib/env";
import { addDays } from "@/lib/calendar/time";
import { fetchSp500Universe, SECTOR_ETFS } from "@/lib/integrations/ssga/universe";
import { fundamentalsSource, macroSources, newsSources, priceSource } from "./sources";
import { getCurrentExperiment, getLatestUniverse, logMethodologyChange } from "@/lib/data/repo";

export const BENCHMARK = "SPY";
export const CONTEXT_ETFS = [BENCHMARK, ...Object.keys(SECTOR_ETFS)];

// ------------------------------------------------------------------ universo

export async function refreshUniverse() {
  const raw = await fetchSp500Universe();
  const res = flags.hasAlpaca() ? filterInvestableUniverse(raw, await listActiveUsEquities()) : { ...raw, excluded: [] };
  if (!flags.hasAlpaca() && !flags.mocksAllowed()) throw new Error("No broker catalog configured");
  const excluded = res.excluded;
  const content = res.members.map((m) => `${m.symbol}|${m.sector}`).sort().join("\n");
  const hash = createHash("sha256").update(content).digest("hex");
  const prev = await getLatestUniverse();
  await sql()`insert into data_cache (key, value, source) values (${"universe:eligibility:" + res.asOf}, ${sql().json({ excluded, unmatched: res.unmatched, reported_count: raw.members.length, eligible_count: res.members.length })}, 'ssga+alpaca') on conflict (key) do update set value = excluded.value, fetched_at = now()`;
  const exists = await sql()`select 1 from universe_snapshots where as_of = ${res.asOf} and content_hash = ${hash}`;
  if (exists.length) return { asOf: res.asOf, changed: false, count: res.members.length, unmatched: res.unmatched, excluded };

  await sql().begin(async (tx) => {
    const [snap] = await tx<{ id: number }[]>`
      insert into universe_snapshots (as_of, source, source_urls, member_count, content_hash)
      values (${res.asOf}, 'ssga:SPY+SelectSectorSPDR+alpaca:activeTradable', ${tx.json(res.sourceUrls)}, ${res.members.length}, ${hash})
      returning id`;
    for (let i = 0; i < res.members.length; i += 500) {
      const chunk = res.members.slice(i, i + 500).map((m) => ({ snapshot_id: snap.id, ...m }));
      await tx`insert into universe_members ${tx(chunk, "snapshot_id", "symbol", "name", "sector", "index_weight", "cusip")}`;
    }
  });

  if (prev) {
    const before = new Set(prev.members.map((m) => m.symbol));
    const after = new Set(res.members.map((m) => m.symbol));
    const added = [...after].filter((s) => !before.has(s));
    const removed = [...before].filter((s) => !after.has(s));
    const exp = await getCurrentExperiment();
    if (exp && (added.length || removed.length)) {
      await logMethodologyChange(exp.id, "universe", `Cambio de composición del S&P 500 al ${res.asOf}: +[${added.join(", ")}] −[${removed.join(", ")}]`, "system:universe-refresh", { removed }, { added });
    }
  }
  return { asOf: res.asOf, changed: true, count: res.members.length, unmatched: res.unmatched, excluded };
}

export async function universeSymbols(): Promise<string[]> {
  const u = await getLatestUniverse();
  if (!u) throw new Error("No hay universo cargado: ejecutar refreshUniverse()");
  return u.members.map((m) => m.symbol);
}

// ------------------------------------------------------------------ precios

type BarInsert = { symbol: string; date: string; adjustment: string; open: number; high: number; low: number; close: number; volume: number | null; vwap: number | null; feed: string; source: string; is_mock: boolean };

async function upsertBars(rows: BarInsert[]) {
  for (let i = 0; i < rows.length; i += 2000) {
    const chunk = rows.slice(i, i + 2000);
    await sql()`insert into price_bars ${sql()(chunk, "symbol", "date", "adjustment", "open", "high", "low", "close", "volume", "vwap", "feed", "source", "is_mock")}
      on conflict (symbol, date, adjustment) do update set open = excluded.open, high = excluded.high, low = excluded.low,
        close = excluded.close, volume = excluded.volume, vwap = excluded.vwap, feed = excluded.feed, source = excluded.source, is_mock = excluded.is_mock, fetched_at = now()
      where not excluded.is_mock or price_bars.is_mock`;
  }
  return rows.length;
}

async function fetchBars(symbols: string[], start: string, end: string, adjustment: "raw" | "all"): Promise<BarInsert[]> {
  const src = priceSource();
  const bars = await src.getDailyBars(symbols, start, end, adjustment);
  return bars.map((b) => ({ ...b, adjustment, feed: src.feed, source: src.id, is_mock: src.isMock }));
}

/**
 * Precios hasta `through` (último día hábil COMPLETO; nunca el día en curso).
 *  - raw: precios reales (valuación, referencia de ejecución). Incremental.
 *  - all: ajustados por splits y dividendos (features y benchmark de rendimiento total).
 *    Como los ajustes reescriben la historia, se rehace completo una vez por semana.
 */
export async function refreshPrices(through: string, opts: { fullAdjusted?: boolean } = {}) {
  const symbols = [...new Set([...(await universeSymbols()), ...CONTEXT_ETFS])];
  const last = await sql()<{ adjustment: string; d: string | null }[]>`
    select adjustment, max(date) as d from price_bars where is_mock = ${priceSource().isMock} group by adjustment`;
  const lastRaw = last.find((x) => x.adjustment === "raw")?.d ?? null;
  const lastAll = last.find((x) => x.adjustment === "all")?.d ?? null;

  const rawStart = lastRaw ? addDays(lastRaw, -5) : addDays(through, -45);
  let n = await upsertBars(await fetchBars(symbols, rawStart, through, "raw"));

  const fullKey = `prices:all:last_full_refresh:${priceSource().id}`;
  const lastFull = await sql()<{ fetched_at: string }[]>`select fetched_at from data_cache where key = ${fullKey}`;
  const stale = !lastFull[0] || Date.now() - Date.parse(lastFull[0].fetched_at) > 6 * 86_400_000;
  const full = opts.fullAdjusted || !lastAll || stale;
  const allStart = full ? addDays(through, -400) : addDays(lastAll!, -5);
  n += await upsertBars(await fetchBars(symbols, allStart, through, "all"));
  if (full) {
    await sql()`insert into data_cache (key, value, source) values (${fullKey}, ${sql().json({ through })}, 'alpaca')
      on conflict (key) do update set value = excluded.value, fetched_at = now()`;
  }
  return { rows: n, through, fullAdjusted: full };
}

// ------------------------------------------------------------------ fundamentales (SEC)

export async function refreshIdentifiers(force = false) {
  const fresh = await sql()<{ n: number }[]>`select count(*)::int as n from company_identifiers where updated_at > now() - interval '7 days'`;
  if (!force && (fresh[0]?.n ?? 0) > 400) return { updated: 0 };
  const src = fundamentalsSource();
  if (!src) return { updated: 0, skipped: "Sin fuente de fundamentales (SEC_USER_AGENT)" };
  const ids = await src.getIdentifiers();
  const map = new Map([...ids].map(([k, v]) => [k, { cik: v.id, title: v.name }]));
  const universe = await universeSymbols();
  const rows = universe.filter((s) => map.has(s)).map((s) => ({ symbol: s, cik: map.get(s)!.cik, sec_name: map.get(s)!.title }));
  if (rows.length)
    await sql()`insert into company_identifiers ${sql()(rows, "symbol", "cik", "sec_name")}
      on conflict (symbol) do update set cik = excluded.cik, sec_name = excluded.sec_name, updated_at = now()`;
  return { updated: rows.length, missing: universe.filter((s) => !map.has(s)) };
}

/**
 * Rotación: prioridad a tenencias y candidatos; luego los nunca descargados y los más antiguos.
 * Sólo se inserta una fila nueva si cambió la última presentación (historial compacto).
 */
export async function refreshFundamentals(asOf: string, priority: string[], limit: number, deadline: number) {
  const src = fundamentalsSource();
  if (!src) return { refreshed: 0, skipped: "SEC_USER_AGENT no configurado" };
  const ids = await sql()<{ symbol: string; cik: string; last: string | null }[]>`
    select ci.symbol, ci.cik, (select max(f.fetched_at)::text from fundamentals f where f.symbol = ci.symbol) as last
    from company_identifiers ci`;
  const pri = new Set(priority);
  const dayMs = 86_400_000;
  const due = ids
    .filter((r) => !r.last || Date.now() - Date.parse(r.last) > (pri.has(r.symbol) ? dayMs : 7 * dayMs))
    .sort((a, b) => Number(pri.has(b.symbol)) - Number(pri.has(a.symbol)) || (a.last ?? "").localeCompare(b.last ?? ""))
    .slice(0, limit);

  let refreshed = 0;
  const errors: string[] = [];
  // Varias empresas comparten CIK (clases A/B): se descarga una vez.
  const byCik = new Map<string, string[]>();
  for (const r of due) byCik.set(r.cik, [...(byCik.get(r.cik) ?? []), r.symbol]);
  for (const [cik, symbols] of byCik) {
    if (Date.now() > deadline) break;
    try {
      const { data, sourceUrl } = await src.getFundamentals(cik, asOf);
      for (const symbol of symbols) {
        const prev = await sql()<{ id: number; latest_filed: string | null }[]>`
          select id, latest_filed from fundamentals where symbol = ${symbol} order by fetched_at desc limit 1`;
        if (prev[0] && prev[0].latest_filed === data.latestFiled) {
          await sql()`update fundamentals set fetched_at = now() where id = ${prev[0].id}`;
        } else {
          await sql()`insert into fundamentals (symbol, cik, latest_filed, latest_period_end, data, source_url)
            values (${symbol}, ${cik}, ${data.latestFiled}, ${data.latestPeriodEnd}, ${sql().json(data as never)}, ${sourceUrl})`;
        }
        refreshed++;
      }
    } catch (e) {
      errors.push(`${symbols.join("/")}: ${(e as Error).message.slice(0, 160)}`);
    }
  }
  return { refreshed, due: due.length, errors };
}

// ------------------------------------------------------------------ noticias y macro

export async function refreshNews(symbols: string[], since: string, until: string) {
  if (!symbols.length) return { stored: 0 };
  let stored = 0;
  for (const src of newsSources()) {
    for (const n of await src.getNews(symbols, since, until)) {
      await sql()`insert into news_items (id, symbols, headline, summary, source, url, published_at)
        values (${n.id}, ${n.symbols}, ${n.headline.slice(0, 500)}, ${n.summary.slice(0, 2000)}, ${n.source}, ${n.url}, ${n.publishedAt})
        on conflict (id) do nothing`;
      stored++;
    }
  }
  return { stored };
}

export async function refreshMacro(asOf?: string) {
  const sources = macroSources();
  if (!sources.length) return { stored: 0, skipped: "FRED_API_KEY no configurada" };
  let stored = 0;
  for (const src of sources) {
    for (const id of Object.keys(src.series)) {
      try {
        for (const o of await src.getSeries(id, asOf)) {
          await sql()`insert into macro_observations (series_id, date, value, realtime_start)
            values (${id}, ${o.date}, ${o.value}, ${o.realtimeStart})
            on conflict (series_id, date) do update set value = excluded.value, realtime_start = excluded.realtime_start, fetched_at = now()`;
          stored++;
        }
      } catch (e) {
        console.warn(`${src.id} ${id}:`, (e as Error).message);
      }
    }
  }
  return { stored };
}
