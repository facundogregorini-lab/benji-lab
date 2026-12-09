import "server-only";
import { env, flags } from "@/lib/env";
import { barDate, getDailyBars, getNews } from "@/lib/integrations/alpaca/data";
import type { NewsSource, PriceSource } from "./types";

export const alpacaPrices: PriceSource = {
  id: "alpaca",
  get feed() {
    return env().ALPACA_DATA_FEED_HISTORICAL;
  },
  isMock: false,
  isAvailable: () => flags.hasAlpaca(),
  async getDailyBars(symbols, start, end, adjustment) {
    const requestedEnd=end.length===10?end+"T23:59:59Z":end;
    // Free historical SIP never requests the most recent 20 minutes or a future timestamp.
    const safeEnd=new Date(Math.min(Date.parse(requestedEnd),Date.now()-20*60_000)).toISOString();
    const data = await getDailyBars(symbols, start.length === 10 ? start + "T00:00:00Z" : start, safeEnd, adjustment);
    return Object.entries(data).flatMap(([symbol, bars]) =>
      bars.filter(b => barDate(b) >= start.slice(0, 10) && barDate(b) <= end.slice(0, 10)).map((b) => ({ symbol, date: barDate(b), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v ?? null, vwap: b.vw ?? null })),
    );
  },
};

export const alpacaNews: NewsSource = {
  id: "alpaca-news",
  isAvailable: () => flags.hasAlpaca(),
  async getNews(symbols, since, until) {
    const out = [];
    for (let i = 0; i < symbols.length; i += 25) {
      const news = await getNews({ symbols: symbols.slice(i, i + 25), start: since, end: until, limit: 50 });
      for (const n of news)
        out.push({
          id: String(n.id),
          symbols: n.symbols ?? [],
          headline: n.headline,
          summary: n.summary ?? "",
          source: n.source ?? null,
          url: n.url ?? null,
          publishedAt: n.created_at,
        });
    }
    return out;
  },
};
