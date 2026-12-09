/**
 * ¿Le gana un participante al S&P 500 de forma estadísticamente significativa?
 *
 * Test: H0: E[r_p − r_b] ≤ 0  vs  H1: E[r_p − r_b] > 0, sobre rendimientos diarios activos.
 * Error estándar robusto a autocorrelación y heterocedasticidad (Newey-West, núcleo de Bartlett),
 * estadístico t con n−1 grados de libertad, p-valor unilateral. Con varios participantes se ajusta
 * por comparaciones múltiples (Holm), para no "encontrar" ganadores por azar.
 *
 * Interpretación: un p-valor bajo indica que el exceso de rendimiento observado sería improbable
 * si el participante no tuviera ventaja real. No prueba causalidad ni persistencia futura.
 */

export const ALPHA_LEVEL = 0.05;
export const MIN_OBS_TEST = 60;

// ---------- distribución t de Student (función beta incompleta regularizada) ----------

function logGamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x;
  const tmp = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let ser = 1.000000000190015;
  for (const ci of c) ser += ci / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function betacf(a: number, b: number, x: number): number {
  const MAXIT = 300;
  const EPS = 3e-14;
  const FPMIN = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a - 1 + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + 1 + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

export function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/** P(T > t) para T ~ t(df). */
export function studentTUpperTail(t: number, df: number): number {
  const x = df / (df + t * t);
  const tail = 0.5 * incompleteBeta(x, df / 2, 0.5);
  return t >= 0 ? tail : 1 - tail;
}

// ---------- test ----------

export function neweyWestSE(xs: number[], lag?: number): number {
  const n = xs.length;
  const m = xs.reduce((s, x) => s + x, 0) / n;
  const e = xs.map((x) => x - m);
  const L = lag ?? Math.floor(4 * (n / 100) ** (2 / 9));
  let s = e.reduce((acc, x) => acc + x * x, 0) / n;
  for (let l = 1; l <= L; l++) {
    let g = 0;
    for (let i = l; i < n; i++) g += e[i] * e[i - l];
    s += 2 * (1 - l / (L + 1)) * (g / n);
  }
  return Math.sqrt(Math.max(s, 0) / n);
}

export interface SignificanceResult {
  n: number;
  meanDailyExcess: number | null;
  annualizedExcess: number | null;
  tStat: number | null;
  pValue: number | null; // unilateral, sin ajustar
  pValueAdjusted: number | null; // Holm
  significant: boolean;
  verdict: "insufficient_data" | "outperforming_significant" | "not_significant" | "underperforming";
  daysNeededEstimate: number | null; // n aproximado para p<0.05 si se mantuviera el efecto observado
}

export function outperformanceTest(active: number[]): Omit<SignificanceResult, "pValueAdjusted" | "significant" | "verdict"> & { verdictRaw: SignificanceResult["verdict"] } {
  const n = active.length;
  if (n < 3) return { n, meanDailyExcess: null, annualizedExcess: null, tStat: null, pValue: null, daysNeededEstimate: null, verdictRaw: "insufficient_data" };
  const mean = active.reduce((s, x) => s + x, 0) / n;
  const se = neweyWestSE(active);
  const t = se > 0 ? mean / se : null;
  const p = t == null ? null : studentTUpperTail(t, n - 1);
  const sdPerObs = se * Math.sqrt(n);
  const needed = mean > 0 && sdPerObs > 0 ? Math.ceil(((1.645 * sdPerObs) / mean) ** 2) : null;
  return {
    n,
    meanDailyExcess: mean,
    annualizedExcess: mean * 252,
    tStat: t,
    pValue: p,
    daysNeededEstimate: needed,
    verdictRaw: n < MIN_OBS_TEST ? "insufficient_data" : mean <= 0 ? "underperforming" : "not_significant",
  };
}

/** Ajuste de Holm-Bonferroni sobre p-valores unilaterales. */
export function holm(pValues: (number | null)[]): (number | null)[] {
  const idx = pValues.map((p, i) => [p, i] as const).filter(([p]) => p != null) as [number, number][];
  idx.sort((a, b) => a[0] - b[0]);
  const m = idx.length;
  const out: (number | null)[] = pValues.map(() => null);
  let running = 0;
  idx.forEach(([p, i], k) => {
    running = Math.max(running, Math.min(1, (m - k) * p));
    out[i] = running;
  });
  return out;
}

export function compareAgainstBenchmark(activeByParticipant: number[][]): SignificanceResult[] {
  const raw = activeByParticipant.map(outperformanceTest);
  const adj = holm(raw.map((r) => (r.n >= MIN_OBS_TEST ? r.pValue : null)));
  return raw.map((r, i) => {
    const significant = r.n >= MIN_OBS_TEST && adj[i] != null && adj[i]! < ALPHA_LEVEL && (r.meanDailyExcess ?? 0) > 0;
    const { verdictRaw, ...rest } = r;
    return { ...rest, pValueAdjusted: adj[i], significant, verdict: significant ? "outperforming_significant" : verdictRaw };
  });
}
