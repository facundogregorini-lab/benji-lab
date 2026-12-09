const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export const fmtUsd = (x: number | null | undefined, digits: 0 | 2 = 2) => (x == null || !Number.isFinite(x) ? "—" : digits === 0 ? usd0.format(x) : usd.format(x));
export const fmtPct = (x: number | null | undefined, digits = 2, sign = true) =>
  x == null || !Number.isFinite(x) ? "—" : `${sign && x > 0 ? "+" : ""}${(x * 100).toFixed(digits)}%`;
export const fmtNum = (x: number | null | undefined, digits = 2) =>
  x == null || !Number.isFinite(x) ? "—" : x.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
export const fmtCompact = (x: number | null | undefined) =>
  x == null || !Number.isFinite(x) ? "—" : Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(x);
export const tone = (x: number | null | undefined) => (x == null ? null : x > 0 ? "pos" : x < 0 ? "neg" : null);
export const fmtDateTime = (s: string | Date | null | undefined) =>
  s ? new Intl.DateTimeFormat("es-AR", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }).format(new Date(s)) + " ET" : "—";
export const fmtDate = (s: string | null | undefined) =>
  s ? new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", dateStyle: "medium" }).format(new Date(`${String(s).slice(0, 10)}T00:00:00Z`)) : "—";

export const VERDICT_LABEL: Record<string, string> = {
  confirmed: "Confirmada",
  partially_confirmed: "Parcialmente confirmada",
  refuted: "Refutada",
  too_early: "Prematuro",
  inconclusive: "No concluyente",
};
export const ACTION_LABEL: Record<string, string> = { buy: "Compra", sell: "Venta", hold: "Mantener" };
export const UNC_LABEL: Record<string, string> = { low: "Baja", medium: "Media", high: "Alta", very_high: "Muy alta" };
export const SIG_LABEL: Record<string, string> = {
  insufficient_data: "Datos insuficientes",
  outperforming_significant: "Le gana al S&P (significativo)",
  not_significant: "Sin evidencia suficiente",
  underperforming: "Por debajo del S&P",
};
export const fmtP = (p: number | null | undefined) => (p == null ? "—" : p < 0.001 ? "<0,001" : p.toFixed(3).replace(".", ","));
