import { describe, expect, it } from "vitest";
import { compareAgainstBenchmark, holm, neweyWestSE, studentTUpperTail } from "./significance";

function lcg(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32 - 0.5) * 0.02;
}

describe("significancia estadística", () => {
  it("cola de la t de Student (valores de tabla)", () => {
    expect(studentTUpperTail(2.0, 10)).toBeCloseTo(0.03669, 4);
    expect(studentTUpperTail(1.645, 1e6)).toBeCloseTo(0.05, 3);
    expect(studentTUpperTail(0, 20)).toBeCloseTo(0.5, 10);
    expect(studentTUpperTail(-2.0, 10)).toBeCloseTo(1 - 0.03669, 4);
  });

  it("Newey-West con lag 0 = error estándar clásico (con divisor n)", () => {
    const xs = [1, 2, 3, 4, 5];
    const m = 3;
    const v = xs.reduce((s, x) => s + (x - m) ** 2, 0) / 5;
    expect(neweyWestSE(xs, 0)).toBeCloseTo(Math.sqrt(v / 5), 12);
  });

  it("Holm", () => {
    expect(holm([0.01, 0.04, 0.03])).toEqual([0.03, expect.closeTo(0.06, 12), expect.closeTo(0.06, 12)]);
    expect(holm([null, 0.02])).toEqual([null, 0.02]);
  });

  it("detecta un exceso fuerte y no declara ganador a ruido puro", () => {
    const g = lcg(5);
    const noise = Array.from({ length: 500 }, () => g());
    const strong = noise.map((x) => x * 0.2 + 0.002);
    const [rNoise, rStrong] = compareAgainstBenchmark([noise, strong]);
    expect(rStrong.significant).toBe(true);
    expect(rStrong.verdict).toBe("outperforming_significant");
    expect(rNoise.significant).toBe(false);
  });

  it("muestra corta → datos insuficientes", () => {
    const [r] = compareAgainstBenchmark([Array.from({ length: 30 }, () => 0.01)]);
    expect(r.verdict).toBe("insufficient_data");
    expect(r.significant).toBe(false);
  });
});
