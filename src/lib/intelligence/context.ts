import "server-only";
import { sql } from "@/lib/db";
import { addDays } from "@/lib/calendar/time";
import { getBars, getCloses, getLatestFundamentals, getLatestUniverse, getLedger } from "@/lib/data/repo";
import { priceFeatures, scoreUniverse, type ScreenRow } from "./screen";
import { valuation, type FundamentalsData } from "@/lib/integrations/sec/fundamentals";
import { replayLedger, valueBook } from "@/lib/portfolio/ledger";
import { SECTOR_ETFS } from "@/lib/integrations/ssga/universe";
import { BENCHMARK } from "./refresh";
import { MACRO_SERIES } from "@/lib/integrations/fred";

const r4 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10_000) / 10_000);

export async function buildScreen(asOf: string): Promise<{ rows: ScreenRow[]; fundamentals: Map<string, FundamentalsData>; prices: Map<string, { close: number; date: string }> }> {
  const u = await getLatestUniverse(asOf);
  if (!u) throw new Error("Universo no disponible");
  const symbols = u.members.map((m) => m.symbol);
  const bars = await getBars(symbols, addDays(asOf, -400), asOf, "all");
  const bySymbol = new Map<string, { date: string; close: number; volume: number | null }[]>();
  for (const b of bars) {
    const arr = bySymbol.get(b.symbol) ?? [];
    arr.push({ date: b.date, close: b.close, volume: b.volume });
    bySymbol.set(b.symbol, arr);
  }
  const raw = await getCloses(symbols, asOf, "raw");
  const fundRows = await getLatestFundamentals(symbols, asOf);
  const fundamentals = new Map<string, FundamentalsData>();
  for (const [s, f] of fundRows) {
    const d = f.data as FundamentalsData;
    // Guardia anti look-ahead: nada presentado después de asOf.
    if (!d.latestFiled || d.latestFiled <= asOf) fundamentals.set(s, d);
  }

  const inputs = u.members.map((m) => {
    const f = fundamentals.get(m.symbol);
    const px = raw.get(m.symbol);
    const v = f && px ? valuation(f, px.close, px.date) : null;
    return {
      symbol: m.symbol,
      sector: m.sector,
      price: px?.date === asOf ? priceFeatures(m.symbol, bySymbol.get(m.symbol) ?? []) : null,
      fcfYield: v?.fcfYield ?? null,
      earningsYield: v?.earningsYield ?? null,
      operatingMargin: f?.derived.operatingMargin ?? null,
      roe: f?.derived.roe ?? null,
      debtToEquity: f?.derived.debtToEquity ?? null,
      revenueGrowthYoY: f?.derived.revenueGrowthYoY ?? null,
    };
  });
  return { rows: scoreUniverse(inputs), fundamentals, prices: raw };
}

export function compactScreenRow(r: ScreenRow, name?: string) {
  return {
    symbol: r.symbol,
    name,
    sector: r.sector,
    price: r.price ? { close_adj: r4(r.price.lastClose), date: r.price.lastDate, r1m: r4(r.price.r1m), r3m: r4(r.price.r3m), r12m_ex1m: r4(r.price.r12m1m), vol3m: r4(r.price.vol3m), from_52w_high: r4(r.price.distFrom52wHigh) } : null,
    fcf_yield: r4(r.fcfYield),
    earnings_yield: r4(r.earningsYield),
    operating_margin: r4(r.operatingMargin),
    roe: r4(r.roe),
    debt_to_equity: r4(r.debtToEquity),
    revenue_growth_yoy: r4(r.revenueGrowthYoY),
    screen_score: r4(r.composite),
    data_coverage: r4(r.coverage),
  };
}

export async function marketContext(asOf: string) {
  const etfs = [BENCHMARK, ...Object.keys(SECTOR_ETFS)];
  const bars = await getBars(etfs, addDays(asOf, -400), asOf, "all");
  const out: Record<string, unknown> = {};
  for (const s of etfs) {
    const f = priceFeatures(s, bars.filter((b) => b.symbol === s).map((b) => ({ date: b.date, close: b.close, volume: b.volume })));
    if (f) out[s] = { label: s === BENCHMARK ? "S&P 500 (SPY, rendimiento total)" : SECTOR_ETFS[s], as_of: f.lastDate, r1m: r4(f.r1m), r3m: r4(f.r3m), r6m: r4(f.r6m), r12m_ex1m: r4(f.r12m1m), vol3m: r4(f.vol3m), from_52w_high: r4(f.distFrom52wHigh) };
  }
  const macro = await sql()<{ series_id: string; date: string; value: number }[]>`
    select distinct on (series_id) series_id, date, value from macro_observations
    where date <= ${asOf} and realtime_start <= ${asOf} order by series_id, date desc`;
  return {
    benchmark_and_sectors: out,
    macro: macro.length
      ? macro.map((m) => ({ series: m.series_id, label: MACRO_SERIES[m.series_id] ?? m.series_id, date: m.date, value: m.value, source: "FRED" }))
      : "Sin datos macroeconómicos configurados (FRED_API_KEY ausente). No inventar cifras macro.",
  };
}

export async function portfolioContext(participantId: string, asOf: string, sectorOf: Map<string, string>) {
  const book = replayLedger(await getLedger(participantId));
  const open = [...book.positions.values()].filter((p) => p.qty > 0).map((p) => p.symbol);
  const closes = await getCloses(open, asOf, "raw");
  const prices = new Map([...closes].map(([s, c]) => [s, c.close]));
  const v = valueBook(book, prices);
  const sectors: Record<string, number> = {};
  for (const r of v.rows) sectors[sectorOf.get(r.symbol) ?? "Unknown"] = (sectors[sectorOf.get(r.symbol) ?? "Unknown"] ?? 0) + r.weight;
  return {
    as_of_prices: asOf,
    total_value: Math.round(v.totalValue * 100) / 100,
    cash: Math.round(book.cash * 100) / 100,
    cash_weight: r4(v.totalValue > 0 ? book.cash / v.totalValue : 1),
    realized_pl: Math.round(book.realizedPl * 100) / 100,
    unrealized_pl: Math.round(v.unrealizedPl * 100) / 100,
    positions: v.rows.map((r) => ({
      symbol: r.symbol,
      sector: sectorOf.get(r.symbol) ?? "Unknown",
      qty: r4(r.qty),
      avg_cost: r4(r.avgPrice),
      price: r4(r.price),
      price_date: closes.get(r.symbol)?.date,
      weight: r4(r.weight),
      unrealized_return: r4(r.unrealizedPct),
    })),
    sector_weights: Object.fromEntries(Object.entries(sectors).map(([k, w]) => [k, r4(w)])),
    book,
    valued: v,
  };
}

/** Historial de decisiones con resultado posterior vs SPY (sólo hasta asOf). */
export async function decisionHistory(participantId: string, asOf: string, opts: { symbol?: string; limit?: number } = {}) {
  const rows = await sql()<{ id: string; trading_date: string; symbol: string; action: string; target_weight: number; thesis: string; horizon: string; uncertainty: string; conviction: number | null; reference_price: number | null; invalidation_conditions: string[]; approved: boolean | null; reasons: unknown }[]>`
    select d.id, d.trading_date, d.symbol, d.action, d.target_weight, d.thesis, d.horizon, d.uncertainty, d.conviction,
      d.reference_price, d.invalidation_conditions, re.approved, re.reasons
    from decisions d left join risk_evaluations re on re.decision_id = d.id
    where d.participant_id = ${participantId} and d.trading_date < ${asOf} and not d.dry_run
      ${opts.symbol ? sql()`and d.symbol = ${opts.symbol}` : sql()``}
      and d.action <> 'hold'
    order by d.created_at desc limit ${opts.limit ?? 25}`;
  if (!rows.length) return [];
  const syms = [...new Set(rows.map((r) => r.symbol))];
  const now = await getCloses([...syms, BENCHMARK], asOf, "all");
  const out = [];
  for (const r of rows) {
    const then = await getCloses([r.symbol, BENCHMARK], r.trading_date, "all");
    const ret = (s: string) => (then.get(s) && now.get(s) ? now.get(s)!.close / then.get(s)!.close - 1 : null);
    const assetR = ret(r.symbol);
    const spyR = ret(BENCHMARK);
    out.push({
      decision_id: r.id,
      date: r.trading_date,
      symbol: r.symbol,
      action: r.action,
      target_weight: r.target_weight,
      thesis: r.thesis,
      horizon: r.horizon,
      uncertainty: r.uncertainty,
      invalidation_conditions: r.invalidation_conditions,
      risk_approved: r.approved,
      outcome_since_decision: { asset_total_return: r4(assetR), spy_total_return: r4(spyR), excess: assetR != null && spyR != null ? r4(assetR - spyR) : null, as_of: asOf },
    });
  }
  return out;
}
