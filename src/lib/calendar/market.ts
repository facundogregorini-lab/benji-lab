import "server-only";
import { flags } from "@/lib/env";
import { sql } from "@/lib/db";
import { getCalendar } from "@/lib/integrations/alpaca/trading";
import { ruleCalendar, type TradingDay } from "./nyse-rules";
import { addDays } from "./time";

/**
 * Calendario bursátil oficial. Fuente primaria: Alpaca /v2/calendar (incluye feriados, cierres
 * anticipados y cierres extraordinarios). Se cachea por año en `data_cache`. Respaldo: reglas NYSE.
 */
const memo = new Map<number, TradingDay[]>();

async function loadYear(year: number): Promise<TradingDay[]> {
  if (memo.has(year)) return memo.get(year)!;
  const key = `calendar:alpaca:${year}`;
  let days: TradingDay[] | null = null;

  try {
    const cached = await sql()<{ value: TradingDay[]; fetched_at: string }[]>`
      select value, fetched_at from data_cache where key = ${key} and (expires_at is null or expires_at > now())`;
    if (cached[0]) days = cached[0].value;
  } catch {
    // sin base de datos
  }

  if (!days && flags.hasAlpaca()) {
    try {
      const raw = await getCalendar(`${year}-01-01`, `${year}-12-31`);
      days = raw.map((d) => ({
        date: d.date,
        open: d.open,
        close: d.close,
        earlyClose: d.close < "16:00",
        source: "alpaca" as const,
      }));
      await sql()`insert into data_cache (key, value, source, expires_at)
        values (${key}, ${sql().json(days as never)}, 'alpaca:/v2/calendar', now() + interval '7 days')
        on conflict (key) do update set value = excluded.value, fetched_at = now(), expires_at = excluded.expires_at`.catch(() => {});
    } catch (e) {
      console.warn("Calendario Alpaca no disponible, uso reglas NYSE:", (e as Error).message);
    }
  }
  days ??= ruleCalendar(`${year}-01-01`, `${year}-12-31`);
  memo.set(year, days);
  return days;
}

/** Días hábiles entre start y end (inclusive). */
export async function tradingDays(start: string, end: string): Promise<TradingDay[]> {
  const out: TradingDay[] = [];
  for (let y = Number(start.slice(0, 4)); y <= Number(end.slice(0, 4)); y++) {
    out.push(...(await loadYear(y)).filter((d) => d.date >= start && d.date <= end));
  }
  return out;
}

/** Ventana amplia alrededor de una fecha (para cálculos de semana/mes). */
export async function calendarAround(date: string): Promise<TradingDay[]> {
  return tradingDays(addDays(date, -45), addDays(date, 45));
}

export async function tradingDayInfo(date: string): Promise<TradingDay | null> {
  return (await tradingDays(date, date))[0] ?? null;
}
