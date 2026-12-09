import { describe, expect, it } from "vitest";
import { executionBuyCheck, isFreshExecutionPrice } from "./execution-check";
const limits = { max_position_weight: 0.20, max_sector_weight: 0.40, max_positions: 5, cash_buffer: 0.01 };
const base = { holdings: [{ symbol: "A", value: 1000, sector: "Tech" }], symbol: "B", sector: "Tech", cash: 9000, amount: 1000, fee: 0, limits };
describe("paper execution recheck", () => {
  it("allows a valid order", () => expect(executionBuyCheck(base)).toBeNull());
  it("rejects missing sector data", () => expect(executionBuyCheck({ ...base, sector: "Unknown" })).toBe("UNKNOWN_EXECUTION_EXPOSURE"));
  it("rejects concentration", () => expect(executionBuyCheck({ ...base, symbol: "A", amount: 1500 })).toBe("MAX_POSITION_WEIGHT_AT_EXECUTION"));
  it("rejects excessive sector exposure", () => expect(executionBuyCheck({ ...base, holdings: [{ symbol: "A", value: 1900, sector: "Tech" }, { symbol: "C", value: 1900, sector: "Tech" }], cash: 6200, amount: 500 })).toBe("MAX_SECTOR_WEIGHT_AT_EXECUTION"));
  it("reserves cash and costs", () => expect(executionBuyCheck({ ...base, cash: 100, amount: 99, fee: 1 })).toBe("INSUFFICIENT_CASH_AT_EXECUTION"));
  it("rejects stale, future or missing quotes", () => {
    const now = Date.parse("2026-12-09T15:00:00Z");
    expect(isFreshExecutionPrice(100, "2026-12-09T14:59:00Z", now)).toBe(true);
    expect(isFreshExecutionPrice(100, "2026-12-09T14:54:00Z", now)).toBe(false);
    expect(isFreshExecutionPrice(100, "2026-12-09T15:00:01Z", now)).toBe(false);
    expect(isFreshExecutionPrice(undefined, undefined, now)).toBe(false);
  });
});
