import type { RiskConfig } from "@/lib/experiment/config";

/**
 * Motor de riesgo determinístico, independiente de la IA.
 * Recibe propuestas (pesos objetivo) y el estado de cartera; devuelve órdenes aprobadas y
 * rechazos con motivo. Nunca ajusta silenciosamente una propuesta para hacerla pasar: si una
 * orden incumple una restricción, se rechaza y se registra. La única transformación permitida
 * es convertir un peso objetivo en un monto (aritmética), recortando por redondeo de centavos.
 */

export interface Holding {
  symbol: string;
  qty: number;
  price: number; // precio de referencia
  sector: string;
}

export interface PortfolioState {
  cash: number;
  holdings: Holding[];
}

export interface Proposal {
  decisionId: string;
  symbol: string;
  action: "buy" | "sell" | "hold";
  targetWeight: number;
  extraordinary: boolean;
}

export interface RiskContext {
  config: RiskConfig;
  universe: Map<string, { sector: string }>;
  prices: Map<string, number>;
  isScheduledRebalance: boolean;
  killSwitch: boolean;
  agentEnabled: boolean;
  budgetExceeded: boolean;
  /** Rotación ya ejecutada en los últimos 30 días (fracción del valor de cartera). */
  turnover30d: number;
  fractionable: (symbol: string) => boolean;
}

export type RejectCode =
  | "KILL_SWITCH"
  | "AGENT_DISABLED"
  | "BUDGET_EXCEEDED"
  | "NOT_IN_UNIVERSE"
  | "NO_PRICE"
  | "INVALID_WEIGHT"
  | "MAX_POSITION_WEIGHT"
  | "MAX_SECTOR_WEIGHT"
  | "MAX_POSITIONS"
  | "INSUFFICIENT_CASH"
  | "SHORT_NOT_ALLOWED"
  | "BELOW_MIN_NOTIONAL"
  | "TURNOVER_LIMIT"
  | "TURNOVER_30D_LIMIT"
  | "NOT_EXTRAORDINARY_ON_OFF_DAY"
  | "ACTION_MISMATCH"
  | "NOT_FRACTIONABLE";

export interface RiskReason {
  code: RejectCode;
  detail: string;
}

export interface OrderIntent {
  decisionId: string;
  symbol: string;
  side: "buy" | "sell";
  notional: number; // USD
  qty: number | null; // para ventas (y compras de acciones no fraccionables)
  price: number;
  closesPosition: boolean;
}

export interface Evaluation {
  decisionId: string;
  symbol: string;
  approved: boolean;
  side: "buy" | "sell" | null;
  proposedNotional: number;
  order: OrderIntent | null;
  reasons: RiskReason[];
  checks: Record<string, number | string | boolean | null>;
}

export interface RiskResult {
  evaluations: Evaluation[];
  approvedOrders: OrderIntent[];
  portfolioValue: number;
  projected: { cash: number; weights: Record<string, number>; sectorWeights: Record<string, number>; positions: number };
  turnover: number;
}

const round2 = (x: number) => Math.floor(x * 100) / 100;
const round6 = (x: number) => Math.floor(x * 1e6) / 1e6;

export function portfolioValue(state: PortfolioState, prices: Map<string, number>): number {
  return state.cash + state.holdings.reduce((s, h) => s + h.qty * (prices.get(h.symbol) ?? h.price), 0);
}

export function evaluateProposals(state: PortfolioState, proposals: Proposal[], ctx: RiskContext): RiskResult {
  const { config } = ctx;
  const value = portfolioValue(state, ctx.prices);
  const evaluations: Evaluation[] = [];
  const approved: OrderIntent[] = [];

  // Estado proyectado (se actualiza a medida que se aprueban órdenes).
  const qty = new Map<string, number>(state.holdings.map((h) => [h.symbol, h.qty]));
  const sectorOf = (s: string) =>
    ctx.universe.get(s)?.sector ?? state.holdings.find((h) => h.symbol === s)?.sector ?? "Unknown";
  let cash = state.cash;
  let traded = 0;

  const priceOf = (s: string) => ctx.prices.get(s) ?? null;
  const weightOf = (s: string) => ((qty.get(s) ?? 0) * (priceOf(s) ?? 0)) / value;
  const sectorWeight = (sector: string) =>
    [...qty.entries()].filter(([s]) => sectorOf(s) === sector).reduce((w, [s]) => w + weightOf(s), 0);
  const positionsCount = () => [...qty.values()].filter((q) => q > 1e-9).length;

  const globalBlock: RiskReason[] = [];
  if (ctx.killSwitch) globalBlock.push({ code: "KILL_SWITCH", detail: "Kill switch activo: no se permiten nuevas órdenes" });
  if (!ctx.agentEnabled) globalBlock.push({ code: "AGENT_DISABLED", detail: "Agente suspendido" });
  if (ctx.budgetExceeded) globalBlock.push({ code: "BUDGET_EXCEEDED", detail: "Presupuesto mensual de IA agotado" });

  const turnoverCap = ctx.isScheduledRebalance ? config.max_turnover_rebalance : config.max_turnover_extraordinary;

  // Ventas primero (liberan efectivo y cupos), luego compras ordenadas por tamaño de cambio.
  const deltas = proposals.map((p) => {
    const price = priceOf(p.symbol);
    const cur = price ? ((qty.get(p.symbol) ?? 0) * price) / value : 0;
    return { p, price, curWeight: cur, delta: p.targetWeight - cur };
  });
  const ordered = [
    ...deltas.filter((d) => d.delta < 0).sort((a, b) => a.delta - b.delta),
    ...deltas.filter((d) => d.delta >= 0).sort((a, b) => b.delta - a.delta),
  ];

  for (const { p, price, curWeight, delta } of ordered) {
    const reasons: RiskReason[] = [];
    const checks: Evaluation["checks"] = { current_weight: curWeight, target_weight: p.targetWeight, price };
    const side: "buy" | "sell" | null = delta > 0 ? "buy" : delta < 0 ? "sell" : null;
    const proposedNotional = Math.abs(delta) * value;

    const reject = (r: RiskReason) => reasons.push(r);

    if (p.action === "hold" || side === null || proposedNotional < 0.005) {
      evaluations.push({
        decisionId: p.decisionId, symbol: p.symbol, approved: true, side: null,
        proposedNotional: 0, order: null, reasons: [], checks: { ...checks, no_trade: true },
      });
      continue;
    }

    if (!Number.isFinite(p.targetWeight) || p.targetWeight < 0 || p.targetWeight > 1)
      reject({ code: "INVALID_WEIGHT", detail: `Peso objetivo inválido: ${p.targetWeight}` });
    if ((p.action === "buy" && side !== "buy") || (p.action === "sell" && side !== "sell"))
      reject({ code: "ACTION_MISMATCH", detail: `Acción '${p.action}' incoherente con el cambio de peso (${side})` });
    if (!ctx.universe.has(p.symbol) && side === "buy")
      reject({ code: "NOT_IN_UNIVERSE", detail: `${p.symbol} no pertenece al universo S&P 500 vigente` });
    if (!price) reject({ code: "NO_PRICE", detail: `Sin precio de referencia para ${p.symbol}` });
    reasons.push(...globalBlock);

    if (!ctx.isScheduledRebalance && !p.extraordinary)
      reject({ code: "NOT_EXTRAORDINARY_ON_OFF_DAY", detail: "Fuera del rebalanceo programado sólo se admiten decisiones extraordinarias justificadas" });

    let notional = round2(proposedNotional);
    let orderQty: number | null = null;
    let closes = false;

    if (side === "sell" && price) {
      const held = qty.get(p.symbol) ?? 0;
      if (held <= 0) reject({ code: "SHORT_NOT_ALLOWED", detail: `No hay posición en ${p.symbol}: venta en corto no permitida` });
      closes = p.targetWeight <= 1e-9;
      orderQty = closes ? held : round6(Math.min(held, proposedNotional / price));
      if (!ctx.fractionable(p.symbol) && !closes) orderQty = Math.floor(orderQty);
      if (orderQty > held + 1e-9) reject({ code: "SHORT_NOT_ALLOWED", detail: "La venta excede la posición" });
      notional = round2(orderQty * price);
    }

    if (side === "buy" && price) {
      const available = cash * (1 - config.cash_buffer);
      if (notional > available + 1e-6)
        reject({ code: "INSUFFICIENT_CASH", detail: `Requiere ${notional.toFixed(2)} y el efectivo utilizable es ${available.toFixed(2)}` });
      if (!ctx.fractionable(p.symbol)) {
        orderQty = Math.floor(notional / price);
        notional = round2(orderQty * price);
        if (orderQty < 1) reject({ code: "NOT_FRACTIONABLE", detail: `${p.symbol} no admite fracciones y el monto no alcanza 1 acción` });
      }
      const newWeight = ((qty.get(p.symbol) ?? 0) * price + notional) / value;
      checks.projected_weight = newWeight;
      if (newWeight > config.max_position_weight + config.weight_tolerance)
        reject({ code: "MAX_POSITION_WEIGHT", detail: `Peso proyectado ${(newWeight * 100).toFixed(2)}% > máximo ${(config.max_position_weight * 100).toFixed(0)}%` });
      const sector = sectorOf(p.symbol);
      const newSector = sectorWeight(sector) + notional / value;
      checks.projected_sector_weight = newSector;
      checks.sector = sector;
      if (newSector > config.max_sector_weight + config.weight_tolerance)
        reject({ code: "MAX_SECTOR_WEIGHT", detail: `Sector ${sector}: ${(newSector * 100).toFixed(2)}% > máximo ${(config.max_sector_weight * 100).toFixed(0)}%` });
      const isNew = (qty.get(p.symbol) ?? 0) <= 1e-9;
      if (isNew && positionsCount() + 1 > config.max_positions)
        reject({ code: "MAX_POSITIONS", detail: `Se superarían ${config.max_positions} posiciones simultáneas` });
    }

    if (notional < config.min_order_notional && !closes)
      reject({ code: "BELOW_MIN_NOTIONAL", detail: `Monto ${notional.toFixed(2)} < mínimo ${config.min_order_notional}` });

    const runTurnover = (traded + notional) / 2 / value;
    checks.run_turnover = runTurnover;
    if (runTurnover > turnoverCap + 1e-9)
      reject({ code: "TURNOVER_LIMIT", detail: `Rotación ${(runTurnover * 100).toFixed(1)}% > límite ${(turnoverCap * 100).toFixed(0)}%` });
    const rolling = ctx.turnover30d + runTurnover;
    checks.turnover_30d = rolling;
    if (rolling > config.max_turnover_30d + 1e-9)
      reject({ code: "TURNOVER_30D_LIMIT", detail: `Rotación 30 días ${(rolling * 100).toFixed(1)}% > límite ${(config.max_turnover_30d * 100).toFixed(0)}%` });

    const ok = reasons.length === 0 && price != null;
    let order: OrderIntent | null = null;
    if (ok) {
      order = { decisionId: p.decisionId, symbol: p.symbol, side, notional, qty: orderQty, price: price!, closesPosition: closes };
      approved.push(order);
      traded += notional;
      if (side === "buy") {
        cash -= notional;
        qty.set(p.symbol, (qty.get(p.symbol) ?? 0) + notional / price!);
      } else {
        cash += notional;
        qty.set(p.symbol, Math.max(0, (qty.get(p.symbol) ?? 0) - (orderQty ?? 0)));
      }
    }
    evaluations.push({ decisionId: p.decisionId, symbol: p.symbol, approved: ok, side, proposedNotional, order, reasons, checks });
  }

  const weights: Record<string, number> = {};
  const sectorWeights: Record<string, number> = {};
  for (const [s, q] of qty) {
    if (q <= 1e-9) continue;
    const w = (q * (priceOf(s) ?? 0)) / value;
    weights[s] = w;
    sectorWeights[sectorOf(s)] = (sectorWeights[sectorOf(s)] ?? 0) + w;
  }
  if (cash < -1e-6) throw new Error("Invariante violado: efectivo proyectado negativo");

  return {
    evaluations,
    approvedOrders: approved,
    portfolioValue: value,
    projected: { cash, weights, sectorWeights, positions: positionsCount() },
    turnover: traded / 2 / value,
  };
}
