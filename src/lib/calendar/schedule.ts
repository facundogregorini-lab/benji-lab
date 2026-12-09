import { daysBetween, isoWeekStart, monthOf } from "./time";
import type { TradingDay } from "./nyse-rules";

/** Lógica pura sobre una lista ordenada de días hábiles. */

export function isFirstTradingDayOfWeek(days: TradingDay[], date: string): boolean {
  const i = days.findIndex((d) => d.date === date);
  if (i < 0) return false;
  return i === 0 || isoWeekStart(days[i - 1].date) !== isoWeekStart(date);
}

export function isFirstTradingDayOfMonth(days: TradingDay[], date: string): boolean {
  const i = days.findIndex((d) => d.date === date);
  if (i < 0) return false;
  return i === 0 || monthOf(days[i - 1].date) !== monthOf(date);
}

export function isLastTradingDayOfMonth(days: TradingDay[], date: string): boolean {
  const i = days.findIndex((d) => d.date === date);
  if (i < 0 || i === days.length - 1) return false;
  return monthOf(days[i + 1].date) !== monthOf(date);
}

export function isRebalanceDay(
  days: TradingDay[],
  date: string,
  frequency: "weekly" | "biweekly" | "monthly",
  experimentStart: string | null,
): boolean {
  if (experimentStart && date === experimentStart) return true; // el día de inicio siempre construye cartera
  if (frequency === "monthly") return isFirstTradingDayOfMonth(days, date);
  if (!isFirstTradingDayOfWeek(days, date)) return false;
  if (frequency === "weekly") return true;
  const anchor = isoWeekStart(experimentStart ?? date);
  return Math.floor(daysBetween(anchor, isoWeekStart(date)) / 7) % 2 === 0;
}

export function previousTradingDay(days: TradingDay[], date: string): string | null {
  const prev = days.filter((d) => d.date < date);
  return prev.length ? prev[prev.length - 1].date : null;
}

export function nextTradingDay(days: TradingDay[], date: string): string | null {
  return days.find((d) => d.date > date)?.date ?? null;
}
