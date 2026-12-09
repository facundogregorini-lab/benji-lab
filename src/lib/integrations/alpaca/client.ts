import "server-only";
import { env } from "@/lib/env";
import { fetchWithRetry, HttpError, RateLimiter } from "@/lib/http";

/**
 * ÚNICO host de trading permitido. No existe variable de entorno que lo cambie.
 * Cualquier intento de usar otro host de trading lanza un error.
 */
export const ALPACA_PAPER_TRADING_URL = "https://paper-api.alpaca.markets" as const;
export const ALPACA_DATA_URL = "https://data.alpaca.markets" as const;
const FORBIDDEN_LIVE_HOST = "api.alpaca.markets";

export function assertPaperTradingUrl(url: string) {
  const host = new URL(url).host;
  if (host === FORBIDDEN_LIVE_HOST || host !== new URL(ALPACA_PAPER_TRADING_URL).host) {
    throw new Error(`Bloqueado: host de trading no permitido (${host}). Sólo paper trading.`);
  }
}

// Plan gratuito: 200 solicitudes/min → ~1 cada 320 ms para no saturar.
const limiter = new RateLimiter(320);

function headers(): Record<string, string> {
  const e = env();
  if (!e.ALPACA_API_KEY_ID || !e.ALPACA_API_SECRET_KEY) {
    throw new Error("Credenciales de Alpaca no configuradas (ALPACA_API_KEY_ID / ALPACA_API_SECRET_KEY)");
  }
  return {
    "APCA-API-KEY-ID": e.ALPACA_API_KEY_ID,
    "APCA-API-SECRET-KEY": e.ALPACA_API_SECRET_KEY,
    Accept: "application/json",
  };
}

export async function alpacaTrading<T>(
  path: string,
  init: { method?: string; body?: unknown; query?: Record<string, string | number | boolean | undefined> } = {},
): Promise<{ status: number; data: T }> {
  const url = new URL(path, ALPACA_PAPER_TRADING_URL);
  for (const [k, v] of Object.entries(init.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
  assertPaperTradingUrl(url.toString());
  const method = init.method ?? "GET";
  const res = await fetchWithRetry(
    url.toString(),
    {
      method,
      headers: { ...headers(), ...(init.body ? { "Content-Type": "application/json" } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
    },
    // POST de órdenes: no se reintenta a ciegas (la idempotencia la maneja el motor con client_order_id).
    { limiter, retries: method === "POST" ? 0 : 3 },
  );
  if (res.status === 204) return { status: 204, data: undefined as T };
  const text = await res.text();
  if (!res.ok) throw new HttpError(res.status, url.toString(), text);
  return { status: res.status, data: (text ? JSON.parse(text) : undefined) as T };
}

export async function alpacaData<T>(path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
  const url = new URL(path, ALPACA_DATA_URL);
  for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, String(v));
  const res = await fetchWithRetry(url.toString(), { headers: headers() }, { limiter, retries: 3 });
  const text = await res.text();
  if (!res.ok) throw new HttpError(res.status, url.toString(), text);
  return JSON.parse(text) as T;
}
