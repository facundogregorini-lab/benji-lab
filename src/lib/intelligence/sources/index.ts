import "server-only";
import { alpacaNews, alpacaPrices } from "./alpaca";
import { fredMacro } from "./fred";
import { mockPrices } from "./mock";
import { secFundamentals } from "./sec";
import { ralliesResearch } from "./rallies";
import type { FundamentalsSource, MacroSource, NewsSource, PriceSource, ResearchSource } from "./types";

export * from "./types";

/**
 * Registro de fuentes. Para sumar un proveedor (p. ej. Rallies MCP como ResearchSource o NewsSource),
 * escribir su adaptador en esta carpeta y agregarlo a la lista correspondiente. El orden define la
 * prioridad: se usa la primera fuente disponible (precios/fundamentales) o todas (noticias/research).
 */
const PRICE_SOURCES: PriceSource[] = [alpacaPrices];
const NEWS_SOURCES: NewsSource[] = [alpacaNews];
const FUNDAMENTALS_SOURCES: FundamentalsSource[] = [secFundamentals];
const MACRO_SOURCES: MacroSource[] = [fredMacro];
const RESEARCH_SOURCES: ResearchSource[] = [ralliesResearch];

/** Fuente de precios activa; el mock sólo entra si no hay ninguna real y ALLOW_MOCKS lo permite. */
export function priceSource(): PriceSource {
  const real = PRICE_SOURCES.find((s) => s.isAvailable());
  if (real) return real;
  if (mockPrices.isAvailable()) return mockPrices;
  throw new Error("Sin fuente de precios disponible (faltan credenciales de Alpaca y ALLOW_MOCKS no está habilitado)");
}
export const newsSources = () => NEWS_SOURCES.filter((s) => s.isAvailable());
export const fundamentalsSource = () => FUNDAMENTALS_SOURCES.find((s) => s.isAvailable()) ?? null;
export const macroSources = () => MACRO_SOURCES.filter((s) => s.isAvailable());
export const researchSources = () => RESEARCH_SOURCES.filter((s) => s.isAvailable());

/** Resumen para el registro de auditoría de cada corrida. */
export function sourcesInUse() {
  let prices: string;
  try {
    prices = priceSource().id;
  } catch {
    prices = "none";
  }
  return {
    prices,
    news: newsSources().map((s) => s.id),
    fundamentals: fundamentalsSource()?.id ?? null,
    macro: macroSources().map((s) => s.id),
    research: researchSources().map((s) => s.id),
  };
}
