/**
 * Contrato que debe cumplir cualquier broker (Alpaca hoy; Interactive Brokers u otros mañana).
 * El motor de ejecución sólo conoce esta interfaz: agregar un broker = escribir un adaptador nuevo
 * y registrarlo en `src/lib/brokers/index.ts`, sin tocar riesgo, análisis ni ledger.
 *
 * Regla del MVP: sólo entornos de simulación. `environment` es el literal "paper" a nivel de tipos
 * y el registro rechaza cualquier adaptador que no lo sea.
 */

/** Identificador persistido en `orders.broker`. Nuevos valores requieren ampliar el CHECK en una migración. */
export type BrokerId = "alpaca_paper";

/** Estados internos de una orden (columna orders.status). */
export type OrderStatus = "pending" | "submitted" | "accepted" | "partially_filled" | "filled" | "canceled" | "expired" | "rejected" | "failed";

export interface BrokerOrder {
  id: string;
  clientOrderId: string;
  status: OrderStatus; // ya normalizado por el adaptador
  brokerStatus: string; // estado original, para auditoría
  filledQty: number;
  filledAvgPrice: number | null;
  filledAt: string | null;
  raw: unknown;
}

export interface BrokerPosition {
  symbol: string;
  qty: number;
  avgEntryPrice: number | null;
}

export interface BrokerDividend {
  id: string; // único por broker → idempotencia en el ledger
  symbol: string;
  qty: number; // acciones que generaron el pago (cuenta completa)
  netAmount: number;
  perShare: number | null;
  date: string; // YYYY-MM-DD
}

export interface MarketOrderRequest {
  symbol: string;
  side: "buy" | "sell";
  clientOrderId: string; // determinístico → idempotencia
  notional?: number; // exactamente uno de notional/qty
  qty?: number;
}

export class BrokerRejection extends Error {
  /** definitive=true: el broker rechazó la orden (no reintentar). false: error transitorio. */
  constructor(message: string, readonly definitive: boolean) {
    super(message);
  }
}

export interface BrokerAdapter {
  readonly id: BrokerId;
  readonly label: string;
  readonly environment: "paper";
  isConfigured(): boolean;
  getClock(): Promise<{ isOpen: boolean; nextOpen: string | null; nextClose: string | null }>;
  getAsset(symbol: string): Promise<{ tradable: boolean; fractionable: boolean } | null>;
  submitMarketOrder(req: MarketOrderRequest): Promise<BrokerOrder>;
  getOrder(brokerOrderId: string): Promise<BrokerOrder | null>;
  getOrderByClientId(clientOrderId: string): Promise<BrokerOrder | null>;
  cancelOrder(brokerOrderId: string): Promise<"canceled" | "not_cancelable">;
  getPositions(): Promise<BrokerPosition[]>;
  getDividends(sinceDate: string): Promise<BrokerDividend[]>;
}
