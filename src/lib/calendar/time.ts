/** Utilidades de fecha en America/New_York (sin dependencias). */

export const NY_TZ = "America/New_York";

const dtf = new Intl.DateTimeFormat("en-US", {
  timeZone: NY_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  weekday: "short",
  hourCycle: "h23",
});

export interface NyParts {
  date: string; // YYYY-MM-DD
  hour: number;
  minute: number;
  weekday: number; // 0 = domingo
}

const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function nyParts(at: Date = new Date()): NyParts {
  const p = Object.fromEntries(dtf.formatToParts(at).map((x) => [x.type, x.value]));
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour),
    minute: Number(p.minute),
    weekday: WD[p.weekday as string],
  };
}

export function nyDate(at: Date = new Date()): string {
  return nyParts(at).date;
}

/** Minutos desde medianoche en NY. */
export function nyMinutes(at: Date = new Date()): number {
  const p = nyParts(at);
  return p.hour * 60 + p.minute;
}

export function parseHHMM(s: string): number {
  const clean = s.includes(":") ? s : `${s.slice(0, 2)}:${s.slice(2)}`;
  const [h, m] = clean.split(":").map(Number);
  return h * 60 + m;
}

/** Aritmética sobre fechas de calendario (UTC puro, sin horas). */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** Lunes (ISO) de la semana que contiene `date`. */
export function isoWeekStart(date: string): string {
  const wd = weekdayOf(date);
  return addDays(date, wd === 0 ? -6 : 1 - wd);
}

export function monthOf(date: string): string {
  return date.slice(0, 7);
}
