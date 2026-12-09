import "server-only";
import { flags } from "@/lib/env";
import { HttpError } from "@/lib/http";
import * as alpaca from "@/lib/integrations/alpaca/trading";
import { BrokerRejection, type BrokerAdapter, type BrokerOrder, type OrderStatus } from "./types";

const STATUS: Record<string, OrderStatus> = {
  new: "accepted",
  accepted: "accepted",
  pending_new: "submitted",
  partially_filled: "partially_filled",
  filled: "filled",
  done_for_day: "partially_filled",
  canceled: "canceled",
  expired: "expired",
  replaced: "canceled",
  rejected: "rejected",
  pending_cancel: "accepted",
  stopped: "accepted",
  suspended: "accepted",
  calculated: "accepted",
};

function normalize(o: alpaca.AlpacaOrder): BrokerOrder {
  return {
    id: o.id,
    clientOrderId: o.client_order_id,
    status: STATUS[o.status] ?? "accepted",
    brokerStatus: o.status,
    filledQty: Number(o.filled_qty ?? 0),
    filledAvgPrice: o.filled_avg_price ? Number(o.filled_avg_price) : null,
    filledAt: o.filled_at,
    raw: o,
  };
}

/** Alpaca Paper Trading. El cliente HTTP fija el host paper-api.alpaca.markets y bloquea el de producción. */
export const alpacaPaper: BrokerAdapter = {
  id: "alpaca_paper",
  label: "Alpaca (paper)",
  environment: "paper",
  isConfigured: () => flags.hasAlpaca(),
  async getClock() {
    const c = await alpaca.getClock();
    return { isOpen: c.is_open, nextOpen: c.next_open, nextClose: c.next_close };
  },
  async getAsset(symbol) {
    try {
      const a = await alpaca.getAsset(symbol);
      return { tradable: a.tradable, fractionable: a.fractionable };
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return null;
      throw e;
    }
  },
  async submitMarketOrder(req) {
    try {
      const o = await alpaca.submitMarketOrder({
        symbol: req.symbol,
        side: req.side,
        client_order_id: req.clientOrderId,
        notional: req.notional != null ? req.notional.toFixed(2) : undefined,
        qty: req.notional == null && req.qty != null ? String(Math.floor(req.qty * 1e9) / 1e9) : undefined,
      });
      return normalize(o);
    } catch (e) {
      if (e instanceof HttpError) {
        const definitive = e.status >= 400 && e.status < 500 && e.status !== 429;
        throw new BrokerRejection(`HTTP ${e.status}: ${e.body.slice(0, 300)}`, definitive);
      }
      throw new BrokerRejection((e as Error).message, false);
    }
  },
  getOrder: async (id) => normalize(await alpaca.getOrder(id)),
  async getOrderByClientId(cid) {
    const o = await alpaca.getOrderByClientId(cid);
    return o ? normalize(o) : null;
  },
  cancelOrder: (id) => alpaca.cancelOrder(id),
  async getPositions() {
    return (await alpaca.getPositions()).map((p) => ({ symbol: p.symbol, qty: Number(p.qty), avgEntryPrice: p.avg_entry_price ? Number(p.avg_entry_price) : null }));
  },
  async getDividends(sinceDate) {
    const acts = await alpaca.getActivities("DIV", `${sinceDate}T00:00:00Z`);
    return acts
      .filter((a) => a.symbol && a.net_amount && a.qty)
      .map((a) => ({
        id: a.id,
        symbol: a.symbol!,
        qty: Number(a.qty),
        netAmount: Number(a.net_amount),
        perShare: a.per_share_amount ? Number(a.per_share_amount) : null,
        date: a.date ?? sinceDate,
      }));
  },
};
