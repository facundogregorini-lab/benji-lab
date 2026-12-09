import "server-only";
import { alpacaData } from "./client";
import { env } from "@/lib/env";

export interface Bar {
  t: string; // timestamp RFC-3339
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  n?: number;
  vw?: number;
}

export type Adjustment = "raw" | "all" | "dividend" | "split";

/**
 * Barras diarias multi-símbolo con paginación (GET /v2/stocks/bars).
 * Plan gratuito: SIP histórico disponible con un retraso de 15 minutos → `end` nunca es "ahora".
 */
export async function getDailyBars(
  symbols: string[],
  start: string,
  end: string,
  adjustment: Adjustment = "raw",
): Promise<Record<string, Bar[]>> {
  const out: Record<string, Bar[]> = {};
  const feed = env().ALPACA_DATA_FEED_HISTORICAL;
  // Lotes de símbolos para mantener URLs razonables.
  for (let i = 0; i < symbols.length; i += 100) {
    const batch = symbols.slice(i, i + 100);
    let pageToken: string | undefined;
    do {
      const res = await alpacaData<{ bars: Record<string, Bar[]> | null; next_page_token: string | null }>(
        "/v2/stocks/bars",
        {
          symbols: batch.join(","),
          timeframe: "1Day",
          start,
          end,
          adjustment,
          feed,
          limit: 10000,
          page_token: pageToken,
        },
      );
      for (const [sym, bars] of Object.entries(res.bars ?? {})) (out[sym] ??= []).push(...bars);
      pageToken = res.next_page_token ?? undefined;
    } while (pageToken);
  }
  return out;
}

export interface LatestTrade {
  p: number; // precio
  s: number;
  t: string;
}

/** Último precio negociado (GET /v2/stocks/trades/latest). En plan gratuito: feed IEX. */
export async function getLatestTrades(symbols: string[]): Promise<Record<string, LatestTrade>> {
  const out: Record<string, LatestTrade> = {};
  for (let i = 0; i < symbols.length; i += 100) {
    const res = await alpacaData<{ trades: Record<string, LatestTrade> }>("/v2/stocks/trades/latest", {
      symbols: symbols.slice(i, i + 100).join(","),
      feed: env().ALPACA_DATA_FEED_LATEST,
    });
    Object.assign(out, res.trades);
  }
  return out;
}

export interface NewsArticle {
  id: number | string;
  headline: string;
  summary?: string;
  author?: string;
  created_at: string;
  updated_at?: string;
  symbols: string[];
  source?: string;
  url?: string;
}

/** Noticias (GET /v1beta1/news). Sin contenido completo: sólo titular y resumen. */
export async function getNews(params: { symbols?: string[]; start?: string; end?: string; limit?: number }) {
  const out: NewsArticle[] = [];
  let pageToken: string | undefined;
  let pages = 0;
  do {
    const res = await alpacaData<{ news: NewsArticle[]; next_page_token: string | null }>("/v1beta1/news", {
      symbols: params.symbols?.join(","),
      start: params.start,
      end: params.end,
      limit: Math.min(params.limit ?? 50, 50),
      sort: "desc",
      include_content: "false",
      page_token: pageToken,
    });
    out.push(...res.news);
    pageToken = res.next_page_token ?? undefined;
    pages++;
  } while (pageToken && pages < 5 && out.length < (params.limit ?? 50));
  return out;
}

const dailyDateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
export function barDate(b: Bar): string {
  // Las barras diarias de Alpaca tienen timestamp a medianoche (hora de NY expresada en UTC).
  return dailyDateFormat.format(new Date(b.t));
}
