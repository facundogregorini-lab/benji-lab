/**
 * MOCK — datos sintéticos SÓLO para desarrollo sin credenciales (ALLOW_MOCKS=true, nunca en producción).
 * Todo lo generado aquí se guarda con is_mock = true y la interfaz lo muestra con la etiqueta "MOCK".
 * Estos datos NO representan precios reales y quedan excluidos de las métricas oficiales.
 */
import { addDays, weekdayOf } from "@/lib/calendar/time";

function hash(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

function rng(seed: number) {
  let s = seed || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

export function mockDailyBars(symbol: string, start: string, end: string) {
  const r = rng(hash(symbol));
  let price = 20 + r() * 400;
  const out: { date: string; open: number; high: number; low: number; close: number; volume: number }[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const wd = weekdayOf(d);
    if (wd === 0 || wd === 6) continue;
    const z = (r() + r() + r() - 1.5) * 2;
    const next = price * (1 + 0.0003 + 0.015 * z);
    out.push({ date: d, open: price, high: Math.max(price, next) * 1.005, low: Math.min(price, next) * 0.995, close: next, volume: Math.round(1e6 * (0.5 + r())) });
    price = next;
  }
  return out;
}
