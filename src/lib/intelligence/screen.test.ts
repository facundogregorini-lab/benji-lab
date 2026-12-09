import { describe, expect, it } from "vitest";
import { priceFeatures, scoreUniverse, selectCandidates, type ScreenInput } from "./screen";

describe("screening", () => {
  it("features de precio", () => {
    const closes = Array.from({ length: 300 }, (_, i) => ({ date: `d${String(i).padStart(3, "0")}`, close: 100 + i, volume: 1000 }));
    const f = priceFeatures("X", closes)!;
    expect(f.lastClose).toBe(399);
    expect(f.r1m).toBeCloseTo(399 / 378 - 1);
    expect(f.r12m1m).toBeCloseTo(378 / 147 - 1);
    expect(f.distFrom52wHigh).toBe(0);
    expect(f.avgDollarVolume20d).toBeCloseTo(((380 + 399) / 2) * 1000);
  });

  it("score sin imputar datos faltantes y selección diversificada", () => {
    const pf = (r: number, vol: number) => ({ symbol: "", lastDate: "", lastClose: 1, r1m: 0, r3m: 0, r6m: 0, r12m1m: r, vol3m: vol, distFrom52wHigh: 0, avgDollarVolume20d: 1, observations: 300 });
    const rows: ScreenInput[] = Array.from({ length: 30 }, (_, i) => ({
      symbol: `S${i}`,
      sector: `Sec${i % 5}`,
      price: pf(i / 30, 0.2 + (i % 7) / 50),
      fcfYield: i % 4 === 0 ? null : i / 100,
      earningsYield: i / 120,
      operatingMargin: (30 - i) / 100,
      roe: 0.1,
      debtToEquity: 0.5,
      revenueGrowthYoY: i % 3 === 0 ? null : (i % 10) / 20,
    }));
    const scored = scoreUniverse(rows);
    expect(scored.every((r) => r.composite >= 0 && r.composite <= 1)).toBe(true);
    expect(scored[0].coverage).toBe(0.8); // growth faltante
    const picked = selectCandidates(scored, 10, new Set(["S29"]));
    expect(picked).toHaveLength(10);
    expect(picked.find((p) => p.symbol === "S29")).toBeUndefined();
    expect(new Set(picked.map((p) => p.sector)).size).toBe(5);
  });
});
