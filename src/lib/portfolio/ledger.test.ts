import { describe, expect, it } from "vitest";
import { replayLedger, valueBook, type LedgerEntry } from "./ledger";

const e = (t: LedgerEntry["entry_type"], amount: number, symbol: string | null = null, qty: number | null = null, at = "2027-01-04T15:00:00Z"): LedgerEntry => ({
  entry_type: t,
  symbol,
  qty,
  price: qty ? Math.abs(amount / qty) : null,
  amount,
  occurred_at: at,
});

describe("ledger", () => {
  it("costo promedio, P&L realizado y dividendos", () => {
    const book = replayLedger([
      e("deposit", 10_000, null, null, "2027-01-04T14:00:00Z"),
      e("buy", -1000, "AAPL", 10, "2027-01-04T15:00:00Z"),
      e("buy", -1200, "AAPL", 10, "2027-01-05T15:00:00Z"),
      e("sell", 1300, "AAPL", 10, "2027-01-06T15:00:00Z"),
      e("dividend", 5, "AAPL", null, "2027-01-07T15:00:00Z"),
    ]);
    const p = book.positions.get("AAPL")!;
    expect(p.qty).toBe(10);
    expect(p.avgPrice).toBeCloseTo(110);
    expect(book.realizedPl).toBeCloseTo(1300 - 1100);
    expect(book.cash).toBeCloseTo(10_000 - 2200 + 1300 + 5);
    expect(book.dividends).toBe(5);
    const v = valueBook(book, new Map([["AAPL", 120]]));
    expect(v.totalValue).toBeCloseTo(book.cash + 1200);
    expect(v.unrealizedPl).toBeCloseTo(100);
  });

  it("rechaza ventas sin posición (sin cortos)", () => {
    expect(() => replayLedger([e("deposit", 100), e("sell", 50, "MSFT", 1)])).toThrow(/sin posición/);
  });

  it("rechaza efectivo negativo (sin apalancamiento)", () => {
    expect(() => replayLedger([e("deposit", 100), e("buy", -150, "MSFT", 1)])).toThrow(/negativo/);
  });

  it("valuar sin precio falla en lugar de inventar", () => {
    const book = replayLedger([e("deposit", 100), e("buy", -50, "KO", 1)]);
    expect(() => valueBook(book, new Map())).toThrow(/Falta precio/);
  });
});
