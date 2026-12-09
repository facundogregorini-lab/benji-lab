import "server-only";
import { env } from "@/lib/env";
import { sql } from "@/lib/db";
import { nyDate } from "@/lib/calendar/time";
import type { ResearchItem, ResearchSource } from "./types";

// Current developer API: https://rallies.ai/docs (2026-12-09).
// Fund performance is isolated from ResearchSource and never fed to Astra.
const BASE = "https://rallies.ai/api/v1";

export async function ralliesGet(path: "/arena/funds" | `/retail-intelligence/stocks/${string}`, params?: URLSearchParams): Promise<unknown> {
  if (path !== "/arena/funds" && !/^\/retail-intelligence\/stocks\/[A-Z0-9.\-]{1,12}$/.test(path)) throw new Error("Invalid Rallies endpoint");
  const key = env().RALLIES_API_KEY;
  if (!key) throw new Error("RALLIES_API_KEY no configurada");
  const url = BASE + path + (params ? "?" + params.toString() : "");
  const response = await fetch(url, {
    method: "GET",
    headers: { "X-Rallies-API-Key": key, Accept: "application/json" },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Rallies HTTP " + response.status);
  const text = await response.text();
  if (text.length > 1_000_000) throw new Error("Rallies response too large");
  return JSON.parse(text);
}

const enabled = () => Boolean(env().RALLIES_API_KEY && env().RALLIES_RESEARCH_ENABLED === "true");
const benchmarkEnabled = () => Boolean(env().RALLIES_API_KEY && env().RALLIES_BENCHMARK_ENABLED === "true");

/** Capture live aggregated research for one screening candidate per session (Free quota: 1 request/minute). Never backfill.
 * This data has an observation timestamp, not a verified original publication timestamp. */
export async function captureRalliesResearch(symbols: string[], tradingDate: string, deadline: number) {
  if (!enabled()) return { stored: 0, skipped: "Rallies research disabled" };
  if (tradingDate !== nyDate()) return { stored: 0, skipped: "No historical inference from live Rallies data" };
  let stored = 0;
  const errors: string[] = [];
  for (const symbol of [...new Set(symbols)].slice(0, 1)) {
    if (Date.now() + 9000 > deadline) break;
    if (!/^[A-Z0-9.\-]{1,12}$/.test(symbol)) continue;
    const key = `rallies:research:${tradingDate}:${symbol}`;
    const exists = await sql()`select 1 from data_cache where key = ${key}`;
    if (exists.length) continue;
    try {
      const payload = await ralliesGet(`/retail-intelligence/stocks/${symbol}`);
      if (!payload || typeof payload !== "object" || Array.isArray(payload) || JSON.stringify(payload).length > 16000) throw new Error("Invalid or oversized stock research payload");
      const observedAt = new Date().toISOString();
      const data = { symbol, observedAt, payload };
      await sql()`insert into data_cache (key, value, source) values (${key}, ${sql().json(data as never)}, 'rallies-retail-intelligence') on conflict (key) do nothing`;
      stored++;
    } catch { errors.push(symbol + ": fuente no disponible o respuesta inválida"); }
  }
  return { stored, errors };
}

export const ralliesResearch: ResearchSource = {
  id: "rallies-retail-intelligence",
  isAvailable: enabled,
  async getResearch(symbols, asOf): Promise<ResearchItem[]> {
    if (!enabled() || !symbols.length || !Number.isFinite(Date.parse(asOf))) return [];
    const rows = await sql()<{ key: string; value: { symbol: string; observedAt: string; payload: unknown }; fetched_at: string }[]>`
      select distinct on (value->>'symbol') key, value, fetched_at::text from data_cache
      where source = 'rallies-retail-intelligence' and value->>'symbol' = any(${symbols})
        and fetched_at <= ${asOf}::timestamptz and fetched_at >= ${asOf}::timestamptz - interval '7 days'
      order by value->>'symbol', fetched_at desc`;
    return rows.filter(r => Number.isFinite(Date.parse(r.value.observedAt)) && Date.parse(r.value.observedAt) <= Date.parse(asOf)).map(r => ({
      id: r.key, symbol: r.value.symbol, kind: "signal", title: "Flujos minoristas agregados (observación, no publicación original)",
      body: JSON.stringify(r.value.payload), source: "Rallies Retail Intelligence", url: "https://rallies.ai/api-docs", publishedAt: r.value.observedAt,
    }));
  },
};

/** Separate external references from the experimental ledger and the investment agent.
 * Keep the provider payload unchanged; do not invent fund identifiers, periods or returns.
 * Snapshots are fetched prospectively. They are not the primary benchmark (SPY). */
export async function captureRalliesBenchmark(tradingDate: string) {
  if (!benchmarkEnabled()) return { stored: false, skipped: "Rallies external reference disabled" };
  if (tradingDate !== nyDate()) return { stored: false, skipped: "No historical backfill" };
  const key = `rallies:benchmark:${tradingDate}`;
  const exists = await sql()`select 1 from data_cache where key = ${key}`;
  if (exists.length) return { stored: false, skipped: "Snapshot already exists" };
  try {
    const payload = await ralliesGet("/arena/funds");
    if (!payload || typeof payload !== "object") throw new Error("Invalid leaderboard payload");
    const observedAt = new Date().toISOString();
    await sql()`insert into data_cache (key, value, source) values (${key}, ${sql().json({ observedAt, payload } as never)}, 'rallies-external-benchmark') on conflict (key) do nothing`;
    return { stored: true, observedAt };
  } catch { return { stored: false, error: "Rallies fund reference unavailable; no synthetic data substituted" }; }
}

export async function latestRalliesBenchmark() {
  const [row] = await sql()<{ value: { observedAt: string; payload: unknown }; fetched_at: string }[]>`
    select value, fetched_at::text from data_cache where source = 'rallies-external-benchmark' order by fetched_at desc limit 1`;
  return row ?? null;
}
