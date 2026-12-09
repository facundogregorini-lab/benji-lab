import "server-only";
import { alpacaTrading } from "./client";
import { HttpError } from "@/lib/http";

// Tipos según la referencia de Trading API (los números llegan como string).
export interface AlpacaAccount {
  id: string;
  account_number: string;
  status: string;
  currency: string;
  cash: string;
  buying_power: string;
  equity: string;
  last_equity: string;
  long_market_value: string;
  trading_blocked: boolean;
  account_blocked: boolean;
}

export interface AlpacaPosition {
  asset_id: string;
  symbol: string;
  qty: string;
  avg_entry_price: string;
  market_value: string;
  current_price: string;
  side: "long" | "short";
  unrealized_pl: string;
}

export interface AlpacaOrder {
  id: string;
  client_order_id: string;
  status: string;
  symbol: string;
  side: "buy" | "sell";
  type: string;
  time_in_force: string;
  qty: string | null;
  notional: string | null;
  filled_qty: string;
  filled_avg_price: string | null;
  submitted_at: string | null;
  filled_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AlpacaClock {
  timestamp: string;
  is_open: boolean;
  next_open: string;
  next_close: string;
}

export interface AlpacaCalendarDay {
  date: string;
  open: string;
  close: string;
  session_open: string;
  session_close: string;
  settlement_date?: string;
}

export interface AlpacaActivity {
  id: string;
  activity_type: string;
  symbol?: string;
  qty?: string;
  price?: string;
  side?: string;
  net_amount?: string;
  per_share_amount?: string;
  date?: string;
  transaction_time?: string;
  order_id?: string;
}

export interface AlpacaAsset {
  symbol: string;
  tradable: boolean;
  fractionable: boolean;
  status: string;
}

export const getAccount = async () => (await alpacaTrading<AlpacaAccount>("/v2/account")).data;
export const getPositions = async () => (await alpacaTrading<AlpacaPosition[]>("/v2/positions")).data;
export const getClock = async () => (await alpacaTrading<AlpacaClock>("/v2/clock")).data;
export const getCalendar = async (start: string, end: string) =>
  (await alpacaTrading<AlpacaCalendarDay[]>("/v2/calendar", { query: { start, end } })).data;
export const getAsset = async (symbol: string) =>
  (await alpacaTrading<AlpacaAsset>(`/v2/assets/${encodeURIComponent(symbol)}`)).data;

/** Read-only catalog of active US equity instruments on the paper host. */
export const listActiveUsEquities = async () =>
  (await alpacaTrading<AlpacaAsset[]>("/v2/assets", { query: { status: "active", asset_class: "us_equity" } })).data;

export const getOrder = async (id: string) =>
  (await alpacaTrading<AlpacaOrder>(`/v2/orders/${encodeURIComponent(id)}`)).data;

export async function getOrderByClientId(clientOrderId: string): Promise<AlpacaOrder | null> {
  try {
    return (
      await alpacaTrading<AlpacaOrder>("/v2/orders:by_client_order_id", {
        query: { client_order_id: clientOrderId },
      })
    ).data;
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  }
}

export async function cancelOrder(id: string): Promise<"canceled" | "not_cancelable"> {
  try {
    await alpacaTrading(`/v2/orders/${encodeURIComponent(id)}`, { method: "DELETE" });
    return "canceled";
  } catch (e) {
    if (e instanceof HttpError && e.status === 422) return "not_cancelable";
    throw e;
  }
}

export const listOrders = async (params: { status?: "open" | "closed" | "all"; after?: string; limit?: number }) =>
  (
    await alpacaTrading<AlpacaOrder[]>("/v2/orders", {
      query: { status: params.status ?? "all", after: params.after, limit: params.limit ?? 500, direction: "asc" },
    })
  ).data;

export interface SubmitOrderInput {
  symbol: string;
  side: "buy" | "sell";
  client_order_id: string;
  notional?: string;
  qty?: string;
}

/**
 * Sólo órdenes de mercado, time_in_force=day (requisito de Alpaca para fraccionales y notional).
 * Sin apalancamiento ni cortos: el motor de riesgo lo garantiza antes de llegar aquí.
 */
export async function submitMarketOrder(input: SubmitOrderInput): Promise<AlpacaOrder> {
  if (!!input.notional === !!input.qty) throw new Error("Debe indicarse exactamente uno: notional o qty");
  const body = {
    symbol: input.symbol,
    side: input.side,
    type: "market",
    time_in_force: "day",
    client_order_id: input.client_order_id,
    ...(input.notional ? { notional: input.notional } : { qty: input.qty }),
  };
  return (await alpacaTrading<AlpacaOrder>("/v2/orders", { method: "POST", body })).data;
}

export const getActivities = async (activityTypes: string, after?: string) =>
  (
    await alpacaTrading<AlpacaActivity[]>("/v2/account/activities", {
      query: { activity_types: activityTypes, after, direction: "asc", page_size: 100 },
    })
  ).data;
