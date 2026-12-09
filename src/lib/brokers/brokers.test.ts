import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/integrations/alpaca/trading", () => ({
  submitMarketOrder: vi.fn(async (b: Record<string, string>) => ({
    id: "o1", client_order_id: b.client_order_id, status: "partially_filled", symbol: b.symbol, side: b.side, type: "market",
    time_in_force: "day", qty: b.qty ?? null, notional: b.notional ?? null, filled_qty: "0.5", filled_avg_price: "100.25",
    submitted_at: null, filled_at: null, created_at: "", updated_at: "",
  })),
  getActivities: vi.fn(async () => [
    { id: "d1", activity_type: "DIV", symbol: "MSFT", qty: "10", net_amount: "7.5", per_share_amount: "0.75", date: "2026-11-10" },
    { id: "d2", activity_type: "DIV", symbol: "AAPL" }, // incompleta → descartada
  ]),
}));

import { getBroker, DEFAULT_BROKER } from "./index";

describe("registro de brokers", () => {
  it("el broker por defecto es paper", () => {
    const b = getBroker();
    expect(b.id).toBe(DEFAULT_BROKER);
    expect(b.environment).toBe("paper");
  });
  it("rechaza ids desconocidos", () => {
    expect(() => getBroker("ibkr_live" as never)).toThrow();
  });
});

describe("adaptador Alpaca paper", () => {
  it("normaliza órdenes y envía exactamente uno de notional/qty", async () => {
    const o = await getBroker().submitMarketOrder({ symbol: "MSFT", side: "buy", clientOrderId: "aal-x", notional: 123.456 });
    expect(o.status).toBe("partially_filled");
    expect(o.filledQty).toBe(0.5);
    expect(o.filledAvgPrice).toBe(100.25);
    const raw = o.raw as { notional: string; qty: string | null };
    expect(raw.notional).toBe("123.46");
    expect(raw.qty).toBeNull();
  });
  it("normaliza dividendos y descarta actividades incompletas", async () => {
    const d = await getBroker().getDividends("2026-11-01");
    expect(d).toEqual([{ id: "d1", symbol: "MSFT", qty: 10, netAmount: 7.5, perShare: 0.75, date: "2026-11-10" }]);
  });
});
