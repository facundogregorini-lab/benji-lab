import { describe, expect, it } from "vitest";
import { easterSunday, isRuleTradingDay, nyseHolidays, ruleCalendar } from "./nyse-rules";
import { isFirstTradingDayOfWeek, isLastTradingDayOfMonth, isRebalanceDay } from "./schedule";
import { nyParts } from "./time";

describe("calendario NYSE por reglas", () => {
  it("Pascua", () => {
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
  });

  it("feriados 2027", () => {
    const h = nyseHolidays(2027);
    for (const d of [
      "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31",
      "2027-06-18", // Juneteenth cae sábado → viernes
      "2027-07-05", // 4 de julio cae domingo → lunes
      "2027-09-06", "2027-11-25",
      "2027-12-24", // Navidad cae sábado → viernes
    ]) expect(h.has(d), d).toBe(true);
  });

  it("año nuevo en sábado no cierra el viernes previo", () => {
    // 2028-01-01 es sábado
    expect(isRuleTradingDay("2027-12-31")).toBe(true);
  });

  it("cierres anticipados", () => {
    const days = ruleCalendar("2026-11-01", "2026-12-31");
    expect(days.find((d) => d.date === "2026-11-27")?.close).toBe("13:00"); // día después de Acción de Gracias
    expect(days.find((d) => d.date === "2026-12-24")?.close).toBe("13:00");
    expect(days.find((d) => d.date === "2026-12-25")).toBeUndefined();
  });

  it("rebalanceo semanal en el primer día hábil de la semana (feriado lunes → martes)", () => {
    const days = ruleCalendar("2027-01-01", "2027-02-28");
    expect(isFirstTradingDayOfWeek(days, "2027-01-19")).toBe(true); // lunes 18 es MLK
    expect(isRebalanceDay(days, "2027-01-19", "weekly", "2027-01-04")).toBe(true);
    expect(isRebalanceDay(days, "2027-01-20", "weekly", "2027-01-04")).toBe(false);
    expect(isRebalanceDay(days, "2027-01-11", "biweekly", "2027-01-04")).toBe(false);
    expect(isRebalanceDay(days, "2027-01-19", "biweekly", "2027-01-04")).toBe(true);
    expect(isRebalanceDay(days, "2027-02-01", "monthly", "2027-01-04")).toBe(true);
    expect(isLastTradingDayOfMonth(days, "2027-01-29")).toBe(true);
  });

  it("zona horaria de NY con horario de verano", () => {
    expect(nyParts(new Date("2027-07-01T13:30:00Z"))).toMatchObject({ date: "2027-07-01", hour: 9, minute: 30 });
    expect(nyParts(new Date("2027-01-04T14:30:00Z"))).toMatchObject({ date: "2027-01-04", hour: 9, minute: 30 });
  });
});
