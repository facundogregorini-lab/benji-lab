/**
 * Selección determinística de candidatos. Reduce el universo (~500) a un conjunto pequeño que se
 * envía al modelo, para controlar costo. Es un PRE-FILTRO metodológico (documentado en el
 * protocolo): el agente puede consultar cualquier otra empresa del universo mediante herramientas.
 *
 * Score = promedio de percentiles (0..1) de cinco familias, cada una sólo con datos disponibles:
 *  valor (FCF yield, earnings yield), calidad (margen operativo, ROE acotado, deuda/patrimonio
 *  invertido), crecimiento (ingresos YoY), momentum (12-1 meses), riesgo (volatilidad invertida).
 * Datos faltantes no se imputan con valores: la familia se omite y baja la "cobertura".
 */

export interface PriceFeatures {
  symbol: string;
  lastDate: string;
  lastClose: number;
  r1m: number | null;
  r3m: number | null;
  r6m: number | null;
  r12m1m: number | null;
  vol3m: number | null;
  distFrom52wHigh: number | null;
  avgDollarVolume20d: number | null;
  observations: number;
}

export function priceFeatures(symbol: string, closes: { date: string; close: number; volume?: number | null }[]): PriceFeatures | null {
  const n = closes.length;
  if (n < 2) return null;
  const c = closes.map((x) => x.close);
  const last = c[n - 1];
  const ret = (lag: number, skip = 0) => (n - 1 - lag >= 0 && c[n - 1 - lag] > 0 ? c[n - 1 - skip] / c[n - 1 - lag] - 1 : null);
  const tail = c.slice(-64);
  const rets: number[] = [];
  for (let i = 1; i < tail.length; i++) rets.push(tail[i] / tail[i - 1] - 1);
  let vol: number | null = null;
  if (rets.length >= 20) {
    const m = rets.reduce((s, x) => s + x, 0) / rets.length;
    vol = Math.sqrt((rets.reduce((s, x) => s + (x - m) ** 2, 0) / (rets.length - 1)) * 252);
  }
  const hi = Math.max(...c.slice(-252));
  const dv = closes.slice(-20).filter((x) => x.volume != null).map((x) => x.close * (x.volume as number));
  return {
    symbol,
    lastDate: closes[n - 1].date,
    lastClose: last,
    r1m: ret(21),
    r3m: ret(63),
    r6m: ret(126),
    r12m1m: n > 252 ? ret(252, 21) : null,
    vol3m: vol,
    distFrom52wHigh: hi > 0 ? last / hi - 1 : null,
    avgDollarVolume20d: dv.length ? dv.reduce((s, x) => s + x, 0) / dv.length : null,
    observations: n,
  };
}

export interface ScreenInput {
  symbol: string;
  sector: string;
  price: PriceFeatures | null;
  fcfYield: number | null;
  earningsYield: number | null;
  operatingMargin: number | null;
  roe: number | null;
  debtToEquity: number | null;
  revenueGrowthYoY: number | null;
}

export interface ScreenRow extends ScreenInput {
  scores: { value: number | null; quality: number | null; growth: number | null; momentum: number | null; risk: number | null };
  composite: number;
  coverage: number;
}

function percentiles(values: (number | null)[], higherIsBetter = true): (number | null)[] {
  const idx = values.map((v, i) => [v, i] as const).filter(([v]) => v != null && Number.isFinite(v)) as [number, number][];
  idx.sort((a, b) => a[0] - b[0]);
  const out: (number | null)[] = values.map(() => null);
  const m = idx.length;
  idx.forEach(([, i], rank) => {
    const p = m > 1 ? rank / (m - 1) : 0.5;
    out[i] = higherIsBetter ? p : 1 - p;
  });
  return out;
}

const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};

export function scoreUniverse(rows: ScreenInput[]): ScreenRow[] {
  const col = (f: (r: ScreenInput) => number | null, hib = true) => percentiles(rows.map(f), hib);
  const fcf = col((r) => r.fcfYield);
  const ey = col((r) => r.earningsYield);
  const om = col((r) => r.operatingMargin);
  const roe = col((r) => (r.roe == null ? null : Math.min(r.roe, 0.6))); // ROE acotado (recompras infladas)
  const de = col((r) => r.debtToEquity, false);
  const gr = col((r) => r.revenueGrowthYoY);
  const mom = col((r) => r.price?.r12m1m ?? null);
  const vol = col((r) => r.price?.vol3m ?? null, false);

  return rows.map((r, i) => {
    const scores = {
      value: avg([fcf[i], ey[i]]),
      quality: avg([om[i], roe[i], de[i]]),
      growth: gr[i],
      momentum: mom[i],
      risk: vol[i],
    };
    const present = Object.values(scores).filter((x) => x != null) as number[];
    const coverage = present.length / 5;
    const composite = present.length ? (present.reduce((s, x) => s + x, 0) / present.length) * (0.6 + 0.4 * coverage) : 0;
    return { ...r, scores, composite, coverage };
  });
}

/**
 * Candidatos: los mejores por score compuesto, más los mejores de cada familia (diversidad de
 * estilos) y un mínimo por sector, sin duplicados. Excluye tenencias (se envían aparte).
 */
export function selectCandidates(scored: ScreenRow[], k: number, exclude: Set<string>): ScreenRow[] {
  const pool = scored.filter((r) => !exclude.has(r.symbol) && r.price != null);
  const picked = new Map<string, ScreenRow>();
  const add = (r: ScreenRow | undefined) => r && picked.size < k && picked.set(r.symbol, r);
  const byComposite = [...pool].sort((a, b) => b.composite - a.composite);
  const half = Math.ceil(k / 2);
  byComposite.slice(0, half).forEach(add);
  for (const fam of ["value", "quality", "growth", "momentum"] as const) {
    [...pool].sort((a, b) => (b.scores[fam] ?? -1) - (a.scores[fam] ?? -1)).slice(0, 2).forEach(add);
  }
  const sectors = [...new Set(pool.map((r) => r.sector))];
  for (const s of sectors) add(byComposite.find((r) => r.sector === s && !picked.has(r.symbol)));
  for (const r of byComposite) if (picked.size < k) add(r);
  return [...picked.values()];
}
