/**
 * Contratos de las fuentes de inteligencia financiera. El pipeline (refresh → context → agente)
 * sólo conoce estas interfaces; cada proveedor es un adaptador intercambiable registrado en
 * `./index.ts`. Así se puede sumar Rallies MCP (u otro) sin tocar el screening, el agente ni el riesgo.
 *
 * Reglas para cualquier fuente nueva:
 *  - Point-in-time: devolver sólo información disponible a la fecha pedida (sin look-ahead).
 *  - Nada de imputar datos faltantes: si no hay dato, no se devuelve.
 *  - Todo texto externo es NO confiable: pasa por `untrusted()` antes de llegar al modelo.
 *  - Marcar `isMock` cuando el dato es sintético.
 */
import type { FundamentalsData } from "@/lib/integrations/sec/fundamentals";

export interface DailyBar {
  symbol: string;
  date: string; // YYYY-MM-DD (sesión NY)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  vwap: number | null;
}
export type PriceAdjustment = "raw" | "all";

export interface PriceSource {
  readonly id: string;
  readonly feed: string;
  readonly isMock: boolean;
  isAvailable(): boolean;
  getDailyBars(symbols: string[], start: string, end: string, adjustment: PriceAdjustment): Promise<DailyBar[]>;
}

export interface NewsItem {
  id: string; // único y estable por fuente
  symbols: string[];
  headline: string;
  summary: string;
  source: string | null;
  url: string | null;
  publishedAt: string;
}
export interface NewsSource {
  readonly id: string;
  isAvailable(): boolean;
  getNews(symbols: string[], since: string, until: string): Promise<NewsItem[]>;
}

export interface FundamentalsSource {
  readonly id: string;
  isAvailable(): boolean;
  /** Mapa ticker → identificador del emisor en la fuente (p. ej. CIK). */
  getIdentifiers(): Promise<Map<string, { id: string; name: string }>>;
  /** Fundamentales point-in-time (sólo lo presentado hasta asOf). */
  getFundamentals(issuerId: string, asOf: string): Promise<{ data: FundamentalsData; sourceUrl: string }>;
}

export interface MacroObservation {
  seriesId: string;
  date: string;
  value: number;
  realtimeStart: string | null;
}
export interface MacroSource {
  readonly id: string;
  readonly series: Record<string, string>;
  isAvailable(): boolean;
  getSeries(seriesId: string, asOf?: string): Promise<MacroObservation[]>;
}

/**
 * Punto de extensión para investigación de terceros (p. ej. Rallies MCP): notas, ratings o señales
 * sobre activos. No está implementado en el MVP; cualquier adaptador futuro debe devolver ítems
 * fechados (publishedAt ≤ asOf), con fuente, y el agente los recibirá como texto no confiable.
 */
export interface ResearchItem {
  id: string;
  symbol: string | null;
  kind: "note" | "rating" | "signal";
  title: string;
  body: string;
  source: string;
  url: string | null;
  publishedAt: string;
}
export interface ResearchSource {
  readonly id: string;
  isAvailable(): boolean;
  getResearch(symbols: string[], asOf: string): Promise<ResearchItem[]>;
}
