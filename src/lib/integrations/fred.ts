import "server-only";
import { env } from "@/lib/env";
import { getJson } from "@/lib/http";

/** FRED (St. Louis Fed). Opcional: requiere FRED_API_KEY gratuita. */
export const MACRO_SERIES: Record<string, string> = {
  DGS3MO: "Rendimiento Tesoro EE.UU. 3 meses (%)",
  DGS10: "Rendimiento Tesoro EE.UU. 10 años (%)",
  T10Y2Y: "Diferencial 10 años − 2 años (pp)",
  FEDFUNDS: "Tasa efectiva de fondos federales (%)",
  CPIAUCSL: "IPC (índice, mensual)",
  UNRATE: "Tasa de desempleo (%)",
  BAMLH0A0HYM2: "Spread high yield ICE BofA (pp)",
};

export async function fetchSeries(seriesId: string, limit = 15) {
  const key = env().FRED_API_KEY;
  if (!key) throw new Error("FRED_API_KEY no configurada");
  const url = new URL("https://api.stlouisfed.org/fred/series/observations");
  url.searchParams.set("series_id", seriesId);
  url.searchParams.set("api_key", key);
  url.searchParams.set("file_type", "json");
  url.searchParams.set("sort_order", "desc");
  url.searchParams.set("limit", String(limit));
  const data = await getJson<{ observations: { date: string; value: string; realtime_start: string }[] }>(url.toString());
  return data.observations
    .filter((o) => o.value !== "." && Number.isFinite(Number(o.value)))
    .map((o) => ({ date: o.date, value: Number(o.value), realtime_start: o.realtime_start }));
}
