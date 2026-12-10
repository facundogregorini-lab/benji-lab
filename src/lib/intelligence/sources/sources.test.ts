import { afterEach, describe, expect, it, vi } from "vitest";

async function load(envVars: Record<string, string | undefined>) {
  vi.resetModules();
  // Unit tests must be independent of live deployment environment flags.
  vi.stubEnv("RALLIES_API_KEY", "");
  vi.stubEnv("RALLIES_RESEARCH_ENABLED", "false");
  for (const [k, v] of Object.entries(envVars)) vi.stubEnv(k, v as string);
  return import("./index");
}

afterEach(() => vi.unstubAllEnvs());

describe("registro de fuentes de inteligencia", () => {
  it("sin credenciales ni mocks no inventa precios", async () => {
    const s = await load({ ALPACA_API_KEY_ID: "", ALPACA_API_SECRET_KEY: "", ALLOW_MOCKS: "false" });
    expect(() => s.priceSource()).toThrow();
  });
  it("con ALLOW_MOCKS usa la fuente MOCK, marcada como tal", async () => {
    const s = await load({ ALPACA_API_KEY_ID: "", ALPACA_API_SECRET_KEY: "", ALLOW_MOCKS: "true", NODE_ENV: "test" });
    const p = s.priceSource();
    expect(p.isMock).toBe(true);
    const bars = await p.getDailyBars(["AAA"], "2026-01-05", "2026-01-09", "raw");
    expect(bars.length).toBe(5);
    expect(bars[0]).toMatchObject({ symbol: "AAA", date: "2026-01-05" });
  });
  it("con credenciales de Alpaca prioriza la fuente real; research vacío en el MVP", async () => {
    const s = await load({ ALPACA_API_KEY_ID: "k", ALPACA_API_SECRET_KEY: "s", ALLOW_MOCKS: "true" });
    expect(s.priceSource().id).toBe("alpaca");
    expect(s.sourcesInUse().research).toEqual([]);
  });
});
