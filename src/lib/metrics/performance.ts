/**
 * Métricas de rendimiento. Todas son funciones puras sobre series diarias alineadas por fecha.
 *
 * Distinción explícita:
 *  - Excess return: rendimiento acumulado de la cartera − rendimiento acumulado del benchmark.
 *    No ajusta por riesgo.
 *  - Alpha (Jensen): intercepto de la regresión de excesos sobre la tasa libre de riesgo,
 *    r_p − r_f = α + β (r_b − r_f) + ε, anualizado. Sólo se informa con muestra suficiente y
 *    siempre acompañado de su error estándar y estadístico t.
 */

export interface DailyPoint {
  date: string;
  value: number;
}

export const TRADING_DAYS = 252;
/** Muestra mínima (días con rendimiento) para mostrar beta/alpha/Sharpe/IR. */
export const MIN_OBS_RISK = 60;
/** Por debajo de esto (≈1 año) todo indicador anualizado se marca como preliminar. */
export const MIN_OBS_STABLE = 252;

export function dailyReturns(series: DailyPoint[]): { date: string; r: number }[] {
  const out: { date: string; r: number }[] = [];
  for (let i = 1; i < series.length; i++) {
    const prev = series[i - 1].value;
    if (prev > 0) out.push({ date: series[i].date, r: series[i].value / prev - 1 });
  }
  return out;
}

export function cumulativeReturn(series: DailyPoint[]): number | null {
  if (series.length < 2 || series[0].value <= 0) return series.length === 1 ? 0 : null;
  return series[series.length - 1].value / series[0].value - 1;
}

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
function variance(xs: number[]): number {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1);
}
function covariance(a: number[], b: number[]): number {
  const ma = mean(a);
  const mb = mean(b);
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - ma) * (b[i] - mb);
  return s / (a.length - 1);
}

export function maxDrawdown(series: DailyPoint[]): { mdd: number; peakDate: string | null; troughDate: string | null } {
  let peak = -Infinity;
  let peakDate: string | null = null;
  let mdd = 0;
  let res = { peakDate: null as string | null, troughDate: null as string | null };
  for (const p of series) {
    if (p.value > peak) {
      peak = p.value;
      peakDate = p.date;
    }
    const dd = peak > 0 ? p.value / peak - 1 : 0;
    if (dd < mdd) {
      mdd = dd;
      res = { peakDate, troughDate: p.date };
    }
  }
  return { mdd, ...res };
}

/** Alinea dos series de rendimientos por fecha. */
export function align(a: { date: string; r: number }[], b: { date: string; r: number }[]) {
  const mb = new Map(b.map((x) => [x.date, x.r]));
  const ra: number[] = [];
  const rb: number[] = [];
  const dates: string[] = [];
  for (const x of a) {
    const y = mb.get(x.date);
    if (y !== undefined) {
      ra.push(x.r);
      rb.push(y);
      dates.push(x.date);
    }
  }
  return { ra, rb, dates };
}

export interface MetricValue {
  value: number | null;
  n: number;
  reliability: "insufficient" | "preliminary" | "ok";
  note?: string;
}

const rel = (n: number, min: number): MetricValue["reliability"] =>
  n < min ? "insufficient" : n < MIN_OBS_STABLE ? "preliminary" : "ok";

export interface PerformanceSummary {
  observations: number;
  cumulativeReturn: number | null;
  benchmarkCumulativeReturn: number | null;
  excessReturn: number | null;
  annualizedVolatility: MetricValue;
  sharpe: MetricValue;
  beta: MetricValue;
  alphaAnnualized: MetricValue & { tStat: number | null; stdErr: number | null };
  informationRatio: MetricValue;
  trackingError: MetricValue;
  maxDrawdown: number;
  benchmarkMaxDrawdown: number;
  periodReturns: { d1: number | null; w1: number | null; m1: number | null; benchmark: { d1: number | null; w1: number | null; m1: number | null } };
}

function trailing(series: DailyPoint[], days: number): number | null {
  if (series.length < 2) return null;
  const last = series[series.length - 1];
  const idx = Math.max(0, series.length - 1 - days);
  return series[idx].value > 0 ? last.value / series[idx].value - 1 : null;
}

/**
 * @param rfAnnual tasa libre de riesgo anual (decimal). Por defecto 0 si no se configura una fuente.
 */
export function summarize(portfolio: DailyPoint[], benchmark: DailyPoint[], rfAnnual = 0): PerformanceSummary {
  const rp = dailyReturns(portfolio);
  const rbAll = dailyReturns(benchmark);
  const { ra, rb } = align(rp, rbAll);
  const n = ra.length;
  const rfD = (1 + rfAnnual) ** (1 / TRADING_DAYS) - 1;

  const vol = n >= 2 ? Math.sqrt(variance(ra) * TRADING_DAYS) : null;
  const ex = ra.map((x) => x - rfD);
  const sharpe = n >= 2 && variance(ex) > 0 ? (mean(ex) / Math.sqrt(variance(ex))) * Math.sqrt(TRADING_DAYS) : null;

  let beta: number | null = null;
  let alpha: number | null = null;
  let alphaSe: number | null = null;
  let alphaT: number | null = null;
  if (n >= 3 && variance(rb) > 0) {
    const y = ra.map((x) => x - rfD);
    const x = rb.map((v) => v - rfD);
    beta = covariance(y, x) / variance(x);
    const a = mean(y) - beta * mean(x);
    const resid = y.map((yi, i) => yi - a - beta! * x[i]);
    const s2 = resid.reduce((s, e) => s + e * e, 0) / (n - 2);
    const sxx = x.reduce((s, xi) => s + (xi - mean(x)) ** 2, 0);
    const seA = Math.sqrt(s2 * (1 / n + mean(x) ** 2 / sxx));
    alpha = a * TRADING_DAYS;
    alphaSe = seA * TRADING_DAYS;
    alphaT = seA > 0 ? a / seA : null;
  }

  const active = ra.map((x, i) => x - rb[i]);
  const te = n >= 2 ? Math.sqrt(variance(active) * TRADING_DAYS) : null;
  const ir = n >= 2 && te && te > 0 ? (mean(active) * TRADING_DAYS) / te : null;

  const cr = cumulativeReturn(portfolio);
  const cb = cumulativeReturn(benchmark);

  return {
    observations: n,
    cumulativeReturn: cr,
    benchmarkCumulativeReturn: cb,
    excessReturn: cr != null && cb != null ? cr - cb : null,
    annualizedVolatility: { value: vol, n, reliability: rel(n, 20) },
    sharpe: { value: n >= MIN_OBS_RISK ? sharpe : null, n, reliability: rel(n, MIN_OBS_RISK) },
    beta: { value: n >= MIN_OBS_RISK ? beta : null, n, reliability: rel(n, MIN_OBS_RISK) },
    alphaAnnualized: {
      value: n >= MIN_OBS_RISK ? alpha : null,
      n,
      reliability: rel(n, MIN_OBS_RISK),
      tStat: n >= MIN_OBS_RISK ? alphaT : null,
      stdErr: n >= MIN_OBS_RISK ? alphaSe : null,
      note: "Alpha de Jensen anualizado; |t| < 2 indica que no es distinguible de cero.",
    },
    informationRatio: { value: n >= MIN_OBS_RISK ? ir : null, n, reliability: rel(n, MIN_OBS_RISK) },
    trackingError: { value: te, n, reliability: rel(n, 20) },
    maxDrawdown: maxDrawdown(portfolio).mdd,
    benchmarkMaxDrawdown: maxDrawdown(benchmark).mdd,
    periodReturns: {
      d1: trailing(portfolio, 1),
      w1: trailing(portfolio, 5),
      m1: trailing(portfolio, 21),
      benchmark: { d1: trailing(benchmark, 1), w1: trailing(benchmark, 5), m1: trailing(benchmark, 21) },
    },
  };
}

/** Rendimientos por mes calendario (último valor del mes vs. último del mes anterior). */
export function monthlyReturns(series: DailyPoint[]): { month: string; r: number }[] {
  const lastByMonth = new Map<string, number>();
  for (const p of series) lastByMonth.set(p.date.slice(0, 7), p.value);
  const months = [...lastByMonth.keys()].sort();
  const out: { month: string; r: number }[] = [];
  let prev = series[0]?.value;
  for (const m of months) {
    const v = lastByMonth.get(m)!;
    if (prev && prev > 0) out.push({ month: m, r: v / prev - 1 });
    prev = v;
  }
  return out;
}

/** Tasa de acierto: proporción de decisiones cerradas/evaluadas con rendimiento > benchmark en el mismo período. */
export function hitRate(outcomes: { excess: number }[]): MetricValue {
  const n = outcomes.length;
  return {
    value: n ? outcomes.filter((o) => o.excess > 0).length / n : null,
    n,
    reliability: n < 20 ? "insufficient" : n < 50 ? "preliminary" : "ok",
  };
}
