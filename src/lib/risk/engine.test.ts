import { describe, expect, it } from "vitest";
import { evaluateProposals, type PortfolioState, type Proposal, type RiskContext } from "./engine";
import { riskConfigSchema } from "@/lib/experiment/config";

const universe = new Map(
  Object.entries({
    AAPL: { sector: "Information Technology" },
    MSFT: { sector: "Information Technology" },
    NVDA: { sector: "Information Technology" },
    JPM: { sector: "Financials" },
    XOM: { sector: "Energy" },
    KO: { sector: "Consumer Staples" },
    NVR: { sector: "Consumer Discretionary" },
  }),
);
const prices = new Map(Object.entries({ AAPL: 200, MSFT: 400, NVDA: 100, JPM: 250, XOM: 110, KO: 60, NVR: 8000, OLD: 50 }));

function ctx(over: Partial<RiskContext> = {}): RiskContext {
  return {
    config: riskConfigSchema.parse({}),
    universe,
    prices,
    isScheduledRebalance: true,
    killSwitch: false,
    agentEnabled: true,
    budgetExceeded: false,
    turnover30d: 0,
    fractionable: (s) => s !== "NVR",
    ...over,
  };
}

const cashOnly: PortfolioState = { cash: 10_000, holdings: [] };
let n = 0;
const prop = (symbol: string, targetWeight: number, action: Proposal["action"] = "buy", extraordinary = false): Proposal => ({
  decisionId: `d${++n}`,
  symbol,
  action,
  targetWeight,
  extraordinary,
});

describe("motor de riesgo", () => {
  it("aprueba una compra dentro de los límites y la convierte en monto", () => {
    const r = evaluateProposals(cashOnly, [prop("AAPL", 0.1)], ctx());
    expect(r.approvedOrders).toHaveLength(1);
    expect(r.approvedOrders[0]).toMatchObject({ symbol: "AAPL", side: "buy", notional: 1000 });
  });

  it("rechaza exposición individual > 20%", () => {
    const r = evaluateProposals(cashOnly, [prop("AAPL", 0.25)], ctx());
    expect(r.approvedOrders).toHaveLength(0);
    expect(r.evaluations[0].reasons.map((x) => x.code)).toContain("MAX_POSITION_WEIGHT");
  });

  it("rechaza exposición sectorial > 40% y registra el motivo", () => {
    const r = evaluateProposals(cashOnly, [prop("AAPL", 0.2), prop("MSFT", 0.2), prop("NVDA", 0.05)], ctx());
    const nvda = r.evaluations.find((e) => e.symbol === "NVDA")!;
    expect(nvda.approved).toBe(false);
    expect(nvda.reasons.map((x) => x.code)).toContain("MAX_SECTOR_WEIGHT");
    expect(r.approvedOrders.map((o) => o.symbol).sort()).toEqual(["AAPL", "MSFT"]);
  });

  it("rechaza activos fuera del universo", () => {
    const r = evaluateProposals(cashOnly, [prop("TSLA_FAKE", 0.05)], ctx({ prices: new Map([...prices, ["TSLA_FAKE", 10]]) }));
    expect(r.evaluations[0].reasons.map((x) => x.code)).toContain("NOT_IN_UNIVERSE");
  });

  it("nunca permite saldo negativo ni apalancamiento", () => {
    const state: PortfolioState = { cash: 500, holdings: [{ symbol: "JPM", qty: 38, price: 250, sector: "Financials" }] };
    const r = evaluateProposals(state, [prop("KO", 0.15)], ctx());
    expect(r.evaluations[0].reasons.map((x) => x.code)).toContain("INSUFFICIENT_CASH");
    expect(r.projected.cash).toBeGreaterThanOrEqual(0);
  });

  it("no permite ventas en corto", () => {
    const r = evaluateProposals(cashOnly, [prop("AAPL", 0, "sell")], ctx());
    // sin posición: no hay cambio de peso → no se genera orden
    expect(r.approvedOrders).toHaveLength(0);
    const state: PortfolioState = { cash: 9000, holdings: [{ symbol: "AAPL", qty: 5, price: 200, sector: "Information Technology" }] };
    const r2 = evaluateProposals(state, [prop("AAPL", 0, "sell")], ctx());
    expect(r2.approvedOrders[0]).toMatchObject({ side: "sell", qty: 5, closesPosition: true });
  });

  it("limita el número de posiciones simultáneas", () => {
    const r = evaluateProposals(cashOnly, [prop("AAPL", 0.1), prop("JPM", 0.1), prop("XOM", 0.1)], ctx({ config: riskConfigSchema.parse({ max_positions: 2 }) }));
    expect(r.approvedOrders).toHaveLength(2);
    expect(r.evaluations.flatMap((e) => e.reasons.map((x) => x.code))).toContain("MAX_POSITIONS");
  });

  it("aplica el kill switch a toda orden nueva", () => {
    const r = evaluateProposals(cashOnly, [prop("AAPL", 0.1)], ctx({ killSwitch: true }));
    expect(r.approvedOrders).toHaveLength(0);
    expect(r.evaluations[0].reasons[0].code).toBe("KILL_SWITCH");
  });

  it("bloquea órdenes si el presupuesto de IA se agotó", () => {
    const r = evaluateProposals(cashOnly, [prop("AAPL", 0.1)], ctx({ budgetExceeded: true }));
    expect(r.evaluations[0].reasons.map((x) => x.code)).toContain("BUDGET_EXCEEDED");
  });

  it("fuera del rebalanceo sólo admite decisiones extraordinarias y con menor rotación", () => {
    const off = ctx({ isScheduledRebalance: false });
    const r1 = evaluateProposals(cashOnly, [prop("AAPL", 0.1)], off);
    expect(r1.evaluations[0].reasons.map((x) => x.code)).toContain("NOT_EXTRAORDINARY_ON_OFF_DAY");
    const r2 = evaluateProposals(cashOnly, [prop("AAPL", 0.1, "buy", true)], off);
    expect(r2.approvedOrders).toHaveLength(1);
    const r3 = evaluateProposals(cashOnly, [prop("AAPL", 0.2, "buy", true), prop("JPM", 0.2, "buy", true)], off);
    expect(r3.evaluations.flatMap((e) => e.reasons.map((x) => x.code))).toContain("TURNOVER_LIMIT");
  });

  it("respeta el límite de rotación acumulada de 30 días", () => {
    const r = evaluateProposals(cashOnly, [prop("AAPL", 0.1)], ctx({ turnover30d: 0.99 }));
    expect(r.evaluations[0].reasons.map((x) => x.code)).toContain("TURNOVER_30D_LIMIT");
  });

  it("procesa ventas antes que compras", () => {
    const state: PortfolioState = { cash: 0, holdings: [{ symbol: "JPM", qty: 40, price: 250, sector: "Financials" }] };
    const r = evaluateProposals(state, [prop("AAPL", 0.1), prop("JPM", 0.5, "sell")], ctx());
    expect(r.approvedOrders.map((o) => o.side)).toEqual(["sell", "buy"]);
  });

  it("acciones no fraccionables se compran en unidades enteras", () => {
    const big: PortfolioState = { cash: 100_000, holdings: [] };
    const r = evaluateProposals(big, [prop("NVR", 0.1)], ctx());
    expect(r.approvedOrders[0].qty).toBe(1);
    expect(r.approvedOrders[0].notional).toBe(8000);
  });

  it("rechaza acción incoherente con el cambio de peso", () => {
    const r = evaluateProposals(cashOnly, [prop("AAPL", 0.1, "sell")], ctx());
    expect(r.evaluations[0].reasons.map((x) => x.code)).toContain("ACTION_MISMATCH");
  });

  it("'hold' nunca genera órdenes", () => {
    const state: PortfolioState = { cash: 9000, holdings: [{ symbol: "AAPL", qty: 5, price: 200, sector: "Information Technology" }] };
    const r = evaluateProposals(state, [prop("AAPL", 0.5, "hold")], ctx());
    expect(r.approvedOrders).toHaveLength(0);
  });
});
