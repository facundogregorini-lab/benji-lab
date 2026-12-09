import "server-only";
import { env } from "@/lib/env";
import { getJson, RateLimiter } from "@/lib/http";
import type { CompanyFacts } from "./fundamentals";

/**
 * SEC EDGAR (data.sec.gov). Sin API key. Requiere User-Agent declarado con contacto.
 * Límite oficial: 10 solicitudes/segundo → usamos ~8/s.
 */
const limiter = new RateLimiter(125);

function ua(): string {
  const v = env().SEC_USER_AGENT;
  if (!v) throw new Error("SEC_USER_AGENT no configurado (formato: 'Nombre Organización contacto@dominio')");
  return v;
}

export const companyFactsUrl = (cik: string) =>
  `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik.padStart(10, "0")}.json`;
export const COMPANY_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json";

export async function fetchCompanyTickers(): Promise<Map<string, { cik: string; title: string }>> {
  const data = await getJson<Record<string, { cik_str: number; ticker: string; title: string }>>(
    COMPANY_TICKERS_URL,
    { headers: { "User-Agent": ua(), Accept: "application/json" } },
    { limiter },
  );
  const map = new Map<string, { cik: string; title: string }>();
  for (const row of Object.values(data)) {
    // SEC usa guion para clases (BRK-B); Alpaca usa punto (BRK.B).
    map.set(row.ticker.toUpperCase().replace(/-/g, "."), {
      cik: String(row.cik_str).padStart(10, "0"),
      title: row.title,
    });
  }
  return map;
}

export async function fetchCompanyFacts(cik: string): Promise<CompanyFacts> {
  return getJson<CompanyFacts>(
    companyFactsUrl(cik),
    { headers: { "User-Agent": ua(), Accept: "application/json" } },
    { limiter, timeoutMs: 60_000 },
  );
}
