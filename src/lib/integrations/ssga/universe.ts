import { readFirstSheet } from "./xlsx";
import { fetchWithRetry } from "@/lib/http";

/**
 * Universo S&P 500 desde archivos oficiales del emisor (State Street / SSGA):
 *  - Componentes: holdings diarios del ETF SPY.
 *  - Sector GICS: holdings de los 11 Select Sector SPDR, que particionan el S&P 500 por sector.
 */
const BASE = "https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-";

export const SECTOR_ETFS: Record<string, string> = {
  XLK: "Information Technology",
  XLF: "Financials",
  XLV: "Health Care",
  XLE: "Energy",
  XLI: "Industrials",
  XLY: "Consumer Discretionary",
  XLP: "Consumer Staples",
  XLU: "Utilities",
  XLB: "Materials",
  XLRE: "Real Estate",
  XLC: "Communication Services",
};

export interface UniverseMember {
  symbol: string;
  name: string;
  sector: string;
  index_weight: number | null;
  cusip: string | null;
}

export interface UniverseResult {
  asOf: string; // YYYY-MM-DD declarado por el archivo
  members: UniverseMember[];
  sourceUrls: string[];
  unmatched: string[];
}

export const holdingsUrl = (etf: string) => `${BASE}${etf.toLowerCase()}.xlsx`;

/** Normaliza tickers al formato Alpaca (BRK.B). */
export function normalizeTicker(t: string): string {
  return t.trim().toUpperCase().replace(/[/ ]/g, ".");
}

const MONTHS: Record<string, string> = {
  Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
  Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12",
};

export function parseAsOf(rows: (string | number | null)[][]): string | null {
  for (const r of rows.slice(0, 6)) {
    const m = /As of (\d{2})-(\w{3})-(\d{4})/.exec(String(r[1] ?? ""));
    if (m) return `${m[3]}-${MONTHS[m[2]]}-${m[1]}`;
  }
  return null;
}

export interface HoldingRow {
  name: string;
  ticker: string;
  cusip: string | null;
  weight: number | null;
}

export function parseHoldings(rows: (string | number | null)[][]): HoldingRow[] {
  const headerIdx = rows.findIndex((r) => r[0] === "Name" && r[1] === "Ticker");
  if (headerIdx < 0) throw new Error("Formato de holdings inesperado: no se encontró encabezado");
  const header = rows[headerIdx].map((x) => String(x ?? ""));
  const col = (n: string) => header.indexOf(n);
  const out: HoldingRow[] = [];
  for (const r of rows.slice(headerIdx + 1)) {
    const ticker = r[col("Ticker")];
    const currency = r[col("Local Currency")];
    if (!ticker || ticker === "-" || typeof ticker !== "string") continue;
    if (currency !== undefined && col("Local Currency") >= 0 && currency !== "USD") continue;
    if (/^CASH|^USD$/i.test(ticker)) continue;
    out.push({
      name: String(r[col("Name")] ?? ticker),
      ticker: normalizeTicker(ticker),
      cusip: r[col("Identifier")] ? String(r[col("Identifier")]) : null,
      weight: typeof r[col("Weight")] === "number" ? (r[col("Weight")] as number) : null,
    });
  }
  return out;
}

async function download(etf: string): Promise<(string | number | null)[][]> {
  const res = await fetchWithRetry(holdingsUrl(etf), { headers: { "User-Agent": "Mozilla/5.0 (research)" } });
  if (!res.ok) throw new Error(`No se pudo descargar holdings de ${etf}: HTTP ${res.status}`);
  return readFirstSheet(Buffer.from(await res.arrayBuffer()));
}

export async function fetchSp500Universe(): Promise<UniverseResult> {
  const spyRows = await download("SPY");
  const asOf = parseAsOf(spyRows);
  if (!asOf) throw new Error("No se pudo leer la fecha 'As of' del archivo de SPY");
  const spy = parseHoldings(spyRows);

  const sectorOf = new Map<string, string>();
  for (const [etf, sector] of Object.entries(SECTOR_ETFS)) {
    for (const h of parseHoldings(await download(etf))) sectorOf.set(h.ticker, sector);
  }

  const members: UniverseMember[] = [];
  const unmatched: string[] = [];
  for (const h of spy) {
    const sector = sectorOf.get(h.ticker);
    if (!sector) {
      unmatched.push(h.ticker);
      continue;
    }
    members.push({ symbol: h.ticker, name: h.name, sector, index_weight: h.weight, cusip: h.cusip });
  }
  return {
    asOf,
    members,
    sourceUrls: [holdingsUrl("SPY"), ...Object.keys(SECTOR_ETFS).map(holdingsUrl)],
    unmatched,
  };
}
