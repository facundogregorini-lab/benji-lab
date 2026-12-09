import { describe, expect, it } from "vitest";
import { cumulativeReturn, dailyReturns, hitRate, maxDrawdown, monthlyReturns, summarize, type DailyPoint } from "./performance";

function seriesFrom(returns: number[], start = 10_000): DailyPoint[] {
  const out: DailyPoint[] = [{ date: day(0), value: start }];
  returns.forEach((r, i) => out.push({ date: day(i + 1), value: out[i].value * (1 + r) }));
  return out;
}
function day(i: number) {
  const d = new Date(Date.UTC(2027, 0, 1) + i * 86_400_000);
  return d.toISOString().slice(0, 10);
}

// Generador determinístico
function lcg(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32 - 0.5) * 0.02;
}

describe("métricas", () => {
  it("rendimiento acumulado y diarios", () => {
    const s = seriesFrom([0.1, -0.05]);
    expect(cumulativeReturn(s)).toBeCloseTo(1.1 * 0.95 - 1, 10);
    expect(dailyReturns(s).map((x) => x.r)).toEqual([expect.closeTo(0.1, 10), expect.closeTo(-0.05, 10)]);
  });

  it("maximum drawdown", () => {
    const s = [10, 12, 9, 11, 8, 13].map((v, i) => ({ date: day(i), value: v }));
    const r = maxDrawdown(s);
    expect(r.mdd).toBeCloseTo(8 / 12 - 1, 10);
    expect(r.peakDate).toBe(day(1));
    expect(r.troughDate).toBe(day(4));
  });

  it("beta = 2 y alpha ≈ 0 para una cartera 2x apalancada sin ruido", () => {
    const g = lcg(7);
    const rb = Array.from({ length: 300 }, () => g());
    const s = summarize(seriesFrom(rb.map((r) => 2 * r)), seriesFrom(rb));
    expect(s.beta.value).toBeCloseTo(2, 8);
    expect(Math.abs(s.alphaAnnualized.value!)).toBeLessThan(1e-8);
    expect(s.beta.reliability).toBe("ok");
  });

  it("alpha positivo detectable con drift constante", () => {
    const g = lcg(11);
    const rb = Array.from({ length: 300 }, () => g());
    const drift = 0.0004; // ~10% anual
    const s = summarize(seriesFrom(rb.map((r) => r + drift)), seriesFrom(rb));
    expect(s.beta.value).toBeCloseTo(1, 6);
    expect(s.alphaAnnualized.value!).toBeCloseTo(drift * 252, 6);
    expect(s.excessReturn!).toBeGreaterThan(0);
  });

  it("no informa métricas de riesgo con muestra insuficiente", () => {
    const g = lcg(3);
    const rb = Array.from({ length: 20 }, () => g());
    const s = summarize(seriesFrom(rb), seriesFrom(rb));
    expect(s.sharpe.value).toBeNull();
    expect(s.beta.value).toBeNull();
    expect(s.alphaAnnualized.value).toBeNull();
    expect(s.sharpe.reliability).toBe("insufficient");
    expect(s.excessReturn).toBeCloseTo(0, 12);
  });

  it("rendimientos mensuales", () => {
    const s: DailyPoint[] = [
      { date: "2027-01-04", value: 100 },
      { date: "2027-01-29", value: 110 },
      { date: "2027-02-26", value: 99 },
    ];
    expect(monthlyReturns(s)).toEqual([
      { month: "2027-01", r: expect.closeTo(0.1, 10) },
      { month: "2027-02", r: expect.closeTo(-0.1, 10) },
    ]);
  });

  it("tasa de acierto con confiabilidad", () => {
    const h = hitRate([{ excess: 0.1 }, { excess: -0.2 }, { excess: 0.05 }]);
    expect(h.value).toBeCloseTo(2 / 3);
    expect(h.reliability).toBe("insufficient");
  });
});
