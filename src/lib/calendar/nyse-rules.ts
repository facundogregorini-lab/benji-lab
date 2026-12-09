import { addDays, weekdayOf } from "./time";

/**
 * Calendario NYSE por reglas (respaldo). La fuente primaria es el calendario de Alpaca (/v2/calendar),
 * que refleja el calendario oficial e incluye cierres extraordinarios (p.ej. duelo nacional) que
 * ninguna regla puede anticipar.
 */

export interface TradingDay {
  date: string;
  open: string; // HH:MM (NY)
  close: string; // HH:MM (NY) — 13:00 en cierres anticipados
  earlyClose: boolean;
  source: "alpaca" | "nyse_rules";
}

function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  const offset = (weekday - weekdayOf(first) + 7) % 7;
  return addDays(first, offset + 7 * (n - 1));
}

function lastWeekday(year: number, month: number, weekday: number): string {
  const nextMonthFirst = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  const last = addDays(nextMonthFirst, -1);
  const back = (weekdayOf(last) - weekday + 7) % 7;
  return addDays(last, -back);
}

export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Sábado → viernes anterior; domingo → lunes siguiente. */
function observed(date: string): string {
  const wd = weekdayOf(date);
  if (wd === 6) return addDays(date, -1);
  if (wd === 0) return addDays(date, 1);
  return date;
}

export function nyseHolidays(year: number): Set<string> {
  const h = new Set<string>();
  // Año Nuevo: si cae sábado, NYSE no cierra el viernes 31-dic anterior (regla NYSE).
  const ny = `${year}-01-01`;
  if (weekdayOf(ny) !== 6) h.add(observed(ny));
  h.add(nthWeekday(year, 1, 1, 3)); // Martin Luther King Jr. Day
  h.add(nthWeekday(year, 2, 1, 3)); // Washington's Birthday
  h.add(addDays(easterSunday(year), -2)); // Good Friday
  h.add(lastWeekday(year, 5, 1)); // Memorial Day
  if (year >= 2022) h.add(observed(`${year}-06-19`)); // Juneteenth
  h.add(observed(`${year}-07-04`)); // Independence Day
  h.add(nthWeekday(year, 9, 1, 1)); // Labor Day
  h.add(nthWeekday(year, 11, 4, 4)); // Thanksgiving
  h.add(observed(`${year}-12-25`)); // Christmas
  return h;
}

export function isRuleTradingDay(date: string): boolean {
  const wd = weekdayOf(date);
  if (wd === 0 || wd === 6) return false;
  return !nyseHolidays(Number(date.slice(0, 4))).has(date);
}

function isEarlyClose(date: string): boolean {
  if (!isRuleTradingDay(date)) return false;
  const y = Number(date.slice(0, 4));
  const thanksgiving = nthWeekday(y, 11, 4, 4);
  if (date === addDays(thanksgiving, 1)) return true;
  if (date === `${y}-07-03`) return true; // víspera de Independence Day (si es día hábil)
  if (date === `${y}-12-24`) return true; // Nochebuena (si es día hábil)
  return false;
}

export function ruleCalendar(start: string, end: string): TradingDay[] {
  const out: TradingDay[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (!isRuleTradingDay(d)) continue;
    const early = isEarlyClose(d);
    out.push({ date: d, open: "09:30", close: early ? "13:00" : "16:00", earlyClose: early, source: "nyse_rules" });
  }
  return out;
}
