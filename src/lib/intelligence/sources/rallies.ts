import "server-only";
import { env } from "@/lib/env";
import { sql } from "@/lib/db";
import { z } from "zod";
import { nyDate } from "@/lib/calendar/time";
import type { ResearchItem, ResearchSource } from "./types";

// Official REST API: https://rallies.ai/api-docs . No AI-fund data is exposed through ResearchSource.
const BASE = "https://api.rallies.ai/v1";
const themesSchema = z.object({
  themes: z.array(z.object({
    label: z.string(),
    sentiment: z.string().optional(),
    question_share_pct: z.number().optional(),
    related_tickers: z.array(z.object({ ticker: z.string() }).passthrough()).optional(),
  }).passthrough()).max(50),
}).passthrough();

export async function ralliesGet(path: "/retail/intent/questions" | "/aifunds/leaderboard", params?: URLSearchParams): Promise<unknown> {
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

/** Capture live aggregated research for at most five screening candidates. Never backfill.
 * This data has an observation timestamp, not a verified original publication timestamp. */
export async function captureRalliesResearch(symbols: string[], tradingDate: string, deadline: number) {
  if (!enabled()) return { stored: 0, skipped: "Rallies research disabled" };
  if (tradingDate !== nyDate()) return { stored: 0, skipped: "No historical inference from live Rallies data" };
  let stored = 0;
  const errors: string[] = [];
  for (const symbol of [...new Set(symbols)].slice(0, 5)) {
    if (Date.now() + 9000 > deadline) break;
    if (!/^[A-Z0-9.\-]{1,12}$/.test(symbol)) continue;
    const key = `rallies:research:${tradingDate}:${symbol}`;
    const exists = await sql()`select 1 from data_cache where key = ${key}`;
    if (exists.length) continue;
    try {
      const payload = themesSchema.parse(await ralliesGet("/retail/intent/questions", new URLSearchParams({ ticker: symbol, days: "7", limit: "5" })));
      const observedAt = new Date().toISOString();
      const data = { symbol, observedAt, themes: payload.themes.map(t => ({ label: t.label, sentiment: t.sentiment ?? null, question_share_pct: t.question_share_pct ?? null, related_tickers: (t.related_tickers ?? []).map(r => r.ticker) })) };
      await sql()`insert into data_cache (key, value, source) values (${key}, ${sql().json(data as never)}, 'rallies-retail-intent') on conflict (key) do nothing`;
      stored++;
    } catch { errors.push(symbol + ": fuente no disponible o respuesta inválida"); }
  }
  return { stored, errors };
}

export const ralliesResearch: ResearchSource = {
  id: "rallies-retail-intent",
  isAvailable: enabled,
  async getResearch(symbols, asOf): Promise<ResearchItem[]> {
    if (!enabled() || !symbols.length || !Number.isFinite(Date.parse(asOf))) return [];
    const rows = await sql()<{ key: string; value: { symbol: string; observedAt: string; themes: unknown }; fetched_at: string }[]>`
      select distinct on (value->>'symbol') key, value, fetched_at::text from data_cache
      where source = 'rallies-retail-intent' and value->>'symbol' = any(${symbols})
        and fetched_at <= ${asOf}::timestamptz and fetched_at >= ${asOf}::timestamptz - interval '7 days'
      order by value->>'symbol', fetched_at desc`;
    return rows.filter(r => Number.isFinite(Date.parse(r.value.observedAt)) && Date.parse(r.value.observedAt) <= Date.parse(asOf)).map(r => ({
      id: r.key, symbol: r.value.symbol, kind: "signal", title: "Interés minorista agregado (observación, no publicación original)",
      body: JSON.stringify(r.value.themes), source: "Rallies Retail Intent", url: "https://rallies.ai/api-docs", publishedAt: r.value.observedAt,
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
    const payload = await ralliesGet("/aifunds/leaderboard");
    if (!payload || typeof payload !== "object") throw new Error("Invalid leaderboard payload");
    const observedAt = new Date().toISOString();
    await sql()`insert into data_cache (key, value, source) values (${key}, ${sql().json({ observedAt, payload } as never)}, 'rallies-external-benchmark') on conflict (key) do nothing`;
    return { stored: true, observedAt };
  } catch { return { stored: false, error: "Rallies leaderboard unavailable; no synthetic data substituted" }; }
}

export async function latestRalliesBenchmark() {
  const [row] = await sql()<{ value: { observedAt: string; payload: unknown }; fetched_at: string }[]>`
    select value, fetched_at::text from data_cache where source = 'rallies-external-benchmark' order by fetched_at desc limit 1`;
  return row ?? null;
}
