import "server-only";
import { flags } from "@/lib/env";
import { mockDailyBars } from "@/lib/integrations/mock";
import type { PriceSource } from "./types";

/** Precios sintéticos para desarrollo sin credenciales. Cada fila queda marcada is_mock=true. */
export const mockPrices: PriceSource = {
  id: "MOCK",
  feed: "mock",
  isMock: true,
  isAvailable: () => flags.mocksAllowed(),
  async getDailyBars(symbols, start, end) {
    return symbols.flatMap((symbol) => mockDailyBars(symbol, start, end).map((b) => ({ symbol, ...b, vwap: null })));
  },
};
