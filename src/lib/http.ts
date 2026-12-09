/**
 * fetch con reintentos controlados (backoff exponencial con jitter) y limitador de tasa por host.
 */

export class HttpError extends Error {
  constructor(
    public status: number,
    public url: string,
    public body: string,
  ) {
    super(`HTTP ${status} en ${redactUrl(url)}: ${body.slice(0, 300)}`);
  }
}

export function redactUrl(url: string): string {
  return url.replace(/(api_key|apikey|key|token)=([^&]+)/gi, "$1=***");
}

/** Limitador simple de intervalo mínimo entre solicitudes (por instancia). */
export class RateLimiter {
  private next = 0;
  constructor(private minIntervalMs: number) {}
  async wait() {
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + this.minIntervalMs;
    if (at > now) await sleep(at - now);
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface RetryOptions {
  retries?: number;
  baseDelayMs?: number;
  limiter?: RateLimiter;
  timeoutMs?: number;
  /** Reintentar también en estos estados (además de 429 y 5xx). */
  retryOn?: number[];
}

export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  opts: RetryOptions = {},
): Promise<Response> {
  const retries = opts.retries ?? 3;
  const base = opts.baseDelayMs ?? 500;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (opts.limiter) await opts.limiter.wait();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 30_000);
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal });
      clearTimeout(timer);
      const retryable = res.status === 429 || res.status >= 500 || (opts.retryOn ?? []).includes(res.status);
      if (retryable && attempt < retries) {
        const ra = Number(res.headers.get("retry-after"));
        const delay = Number.isFinite(ra) && ra > 0 ? ra * 1000 : base * 2 ** attempt + Math.random() * 250;
        await res.body?.cancel();
        await sleep(Math.min(delay, 20_000));
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries) {
        await sleep(base * 2 ** attempt + Math.random() * 250);
        continue;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`fetch falló: ${redactUrl(url)}`);
}

export async function getJson<T>(url: string, init: RequestInit = {}, opts: RetryOptions = {}): Promise<T> {
  const res = await fetchWithRetry(url, init, opts);
  if (!res.ok) throw new HttpError(res.status, url, await res.text());
  return (await res.json()) as T;
}
