import "server-only";
import { sql, logError } from "@/lib/db";
import { flags } from "@/lib/env";
import { getConfig, getCurrentExperiment, getLedger, getParticipants } from "@/lib/data/repo";
import { replayLedger } from "@/lib/portfolio/ledger";
import {
  cancelOrder, getActivities, getClock, getOrder, getOrderByClientId, getPositions, submitMarketOrder, type AlpacaOrder,
} from "@/lib/integrations/alpaca/trading";
import { HttpError, sleep } from "@/lib/http";
import { nyDate } from "@/lib/calendar/time";

/**
 * Motor de ejecución. Separado del análisis: sólo envía órdenes que el motor de riesgo aprobó y
 * que quedaron en estado 'pending'. Garantías:
 *  - Sólo paper trading (host fijo en el cliente).
 *  - Idempotencia: client_order_id determinístico; antes de enviar se consulta si ya existe.
 *  - Ventas antes que compras; las compras se verifican contra el efectivo INTERNO del experimento
 *    (nunca contra el buying power de la cuenta de Alpaca).
 *  - Kill switch verificado inmediatamente antes de cada envío.
 */

interface OrderRow {
  id: string;
  participant_id: string;
  client_order_id: string;
  broker_order_id: string | null;
  symbol: string;
  side: "buy" | "sell";
  notional: number | null;
  qty: number | null;
  status: string;
  reference_price: number | null;
  created_at: string;
}

const TERMINAL = new Set(["filled", "canceled", "expired", "rejected", "failed"]);
const mapStatus = (s: string) =>
  ({ new: "accepted", accepted: "accepted", pending_new: "submitted", partially_filled: "partially_filled", filled: "filled", done_for_day: "partially_filled", canceled: "canceled", expired: "expired", replaced: "canceled", rejected: "rejected", pending_cancel: "accepted", stopped: "accepted", suspended: "accepted", calculated: "accepted" })[s] ?? "accepted";

async function killSwitchOn(experimentId: string): Promise<boolean> {
  if (flags.hardKillSwitch()) return true;
  const { config } = await getConfig(experimentId);
  return config.kill_switch;
}

async function event(orderId: string, status: string, payload: unknown) {
  await sql()`insert into order_events (order_id, status, payload) values (${orderId}, ${status}, ${sql().json((payload ?? null) as never)})`;
}

/** Aplica el estado del broker a la orden local y, si es terminal con ejecución, registra el fill en el ledger. */
export async function applyBrokerState(order: OrderRow, b: AlpacaOrder, commissionBps: number) {
  const status = mapStatus(b.status);
  const filledQty = Number(b.filled_qty ?? 0);
  const avg = b.filled_avg_price ? Number(b.filled_avg_price) : null;
  const slip = avg && order.reference_price ? ((avg - order.reference_price) / order.reference_price) * 1e4 * (order.side === "buy" ? 1 : -1) : null;
  const commission = avg ? (filledQty * avg * commissionBps) / 1e4 : 0;
  await sql()`update orders set status = ${status}, broker_order_id = ${b.id}, filled_qty = ${filledQty}, filled_avg_price = ${avg},
      filled_at = ${b.filled_at}, slippage_bps = ${slip}, commission = ${commission}, raw = ${sql().json(b as never)}, updated_at = now()
    where id = ${order.id}`;
  if (status !== order.status) await event(order.id, status, { filled_qty: filledQty, avg });

  if (TERMINAL.has(status) && filledQty > 0 && avg) {
    const gross = filledQty * avg;
    const amount = order.side === "buy" ? -(gross + commission) : gross - commission;
    await sql()`insert into ledger_entries (participant_id, entry_type, symbol, qty, price, amount, occurred_at, trade_date, order_id, external_ref, note)
      values (${order.participant_id}, ${order.side}, ${order.symbol}, ${order.side === "buy" ? filledQty : -filledQty}, ${avg}, ${amount},
        ${b.filled_at ?? new Date().toISOString()}, ${nyDate(new Date(b.filled_at ?? Date.now()))}, ${order.id}, ${`fill:${b.id}`},
        ${commission ? `Comisión simulada ${commissionBps} bps` : null})
      on conflict (participant_id, external_ref) do nothing`;
  }
  return status;
}

async function submitOne(order: OrderRow, availableCash: number | null): Promise<{ submitted: boolean; reason?: string }> {
  // Idempotencia: ¿ya existe en Alpaca con este client_order_id?
  const existing = await getOrderByClientId(order.client_order_id);
  if (existing) {
    await sql()`update orders set broker_order_id = ${existing.id}, status = 'submitted', submitted_at = coalesce(submitted_at, now()) where id = ${order.id}`;
    await event(order.id, "submitted", { recovered: true });
    return { submitted: true };
  }
  if (order.side === "buy" && availableCash != null) {
    const need = order.notional ?? (order.qty ?? 0) * (order.reference_price ?? 0) * 1.02;
    if (need > availableCash + 1e-6) {
      await sql()`update orders set status = 'rejected', error = ${`INSUFFICIENT_CASH_AT_EXECUTION: requiere ${need.toFixed(2)}, disponible ${availableCash.toFixed(2)}`}, updated_at = now() where id = ${order.id}`;
      await event(order.id, "rejected", { reason: "INSUFFICIENT_CASH_AT_EXECUTION" });
      return { submitted: false, reason: "cash" };
    }
  }
  try {
    const b = await submitMarketOrder({
      symbol: order.symbol,
      side: order.side,
      client_order_id: order.client_order_id,
      notional: order.notional != null ? order.notional.toFixed(2) : undefined,
      qty: order.notional == null && order.qty != null ? String(Math.floor(order.qty * 1e9) / 1e9) : undefined,
    });
    await sql()`update orders set broker_order_id = ${b.id}, status = 'submitted', submitted_at = now(), raw = ${sql().json(b as never)}, updated_at = now() where id = ${order.id}`;
    await event(order.id, "submitted", { broker_status: b.status });
    return { submitted: true };
  } catch (e) {
    // Si la respuesta se perdió pero la orden llegó, la próxima pasada la recupera por client_order_id.
    const msg = e instanceof HttpError ? `HTTP ${e.status}: ${e.body.slice(0, 300)}` : (e as Error).message;
    const definitive = e instanceof HttpError && e.status >= 400 && e.status < 500 && e.status !== 429;
    await sql()`update orders set status = ${definitive ? "rejected" : "pending"}, error = ${msg}, updated_at = now() where id = ${order.id}`;
    await event(order.id, definitive ? "rejected" : "submit_error", { error: msg });
    return { submitted: false, reason: msg };
  }
}

/** Sincroniza órdenes abiertas con el broker. */
export async function syncOpenOrders(commissionBps: number) {
  const open = await sql()<OrderRow[]>`
    select * from orders where broker = 'alpaca_paper' and status in ('submitted','accepted','partially_filled')`;
  for (const o of open) {
    try {
      const b = o.broker_order_id ? await getOrder(o.broker_order_id) : await getOrderByClientId(o.client_order_id);
      if (b) await applyBrokerState(o, b, commissionBps);
    } catch (e) {
      await logError("execution.sync", e, { order: o.id });
    }
  }
  return open.length;
}

async function waitForFills(ids: string[], commissionBps: number, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await syncOpenOrders(commissionBps);
    const pending = await sql()<{ n: number }[]>`select count(*)::int as n from orders where id = any(${ids}) and status in ('submitted','accepted','partially_filled')`;
    if (pending[0].n === 0) return true;
    await sleep(3000);
  }
  return false;
}

export async function executePendingOrders(tradingDate: string) {
  const exp = await getCurrentExperiment();
  if (!exp || exp.status !== "active") return { skipped: "Experimento no activo" };
  if (!flags.hasAlpaca()) return { skipped: "Sin credenciales de Alpaca" };
  const { config } = await getConfig(exp.id);
  if (config.execution_mode !== "paper") return { skipped: "Modo dry-run: no se envían órdenes" };

  // Órdenes de días anteriores que nunca se enviaron: expiran (no se arrastran decisiones viejas).
  await sql()`update orders set status = 'expired', error = 'No ejecutada en su sesión', updated_at = now()
    where broker = 'alpaca_paper' and status = 'pending' and (created_at at time zone 'America/New_York')::date < ${tradingDate}
      and decision_id in (select id from decisions where trading_date < ${tradingDate})`;

  const clock = await getClock();
  if (!clock.is_open) return { skipped: "Mercado cerrado" };

  const traders = (await getParticipants(exp.id)).filter((p) => p.kind !== "passive_benchmark" && p.active !== false);
  const out: Record<string, unknown> = {};
  for (const p of traders) out[p.slug] = await executeFor(exp.id, p.id, tradingDate, config);
  return out;
}

async function executeFor(experimentId: string, participantId: string, tradingDate: string, config: Awaited<ReturnType<typeof getConfig>>["config"]) {
  // Órdenes de la IA: sólo las de decisiones de hoy. Manuales: las creadas hoy (hora NY).
  const pending = await sql()<OrderRow[]>`
    select o.* from orders o left join decisions d on d.id = o.decision_id
    where o.participant_id = ${participantId} and o.broker = 'alpaca_paper' and o.status = 'pending'
      and ((o.origin = 'agent' and d.trading_date = ${tradingDate})
        or (o.origin = 'manual' and (o.created_at at time zone 'America/New_York')::date = ${tradingDate}))
    order by case when o.side = 'sell' then 0 else 1 end, o.created_at`;
  if (!pending.length) return { submitted: 0 };

  const result = { submitted: 0, rejected: 0, killSwitch: false };
  const sells = pending.filter((o) => o.side === "sell");
  const buys = pending.filter((o) => o.side === "buy");

  for (const o of sells) {
    if (await killSwitchOn(experimentId)) {
      result.killSwitch = true;
      break;
    }
    const r = await submitOne(o, null);
    if (r.submitted) result.submitted++;
    else result.rejected++;
  }
  if (sells.length) await waitForFills(sells.map((s) => s.id), config.simulated_commission_bps, 90_000);

  // Efectivo interno disponible (ledger) menos compras ya enviadas y aún no ejecutadas.
  const book = replayLedger(await getLedger(participantId));
  const inflight = await sql()<{ n: number | null }[]>`
    select coalesce(sum(coalesce(notional, qty * reference_price)), 0) as n from orders
    where participant_id = ${participantId} and side = 'buy' and status in ('submitted','accepted','partially_filled')`;
  let available = (book.cash - Number(inflight[0].n ?? 0)) * (1 - config.risk.cash_buffer / 2);

  for (const o of buys) {
    if (result.killSwitch || (await killSwitchOn(experimentId))) {
      result.killSwitch = true;
      break;
    }
    const r = await submitOne(o, available);
    if (r.submitted) {
      result.submitted++;
      available -= o.notional ?? (o.qty ?? 0) * (o.reference_price ?? 0);
    } else result.rejected++;
  }
  if (buys.length) await waitForFills(buys.map((b) => b.id), config.simulated_commission_bps, 60_000);
  return result;
}

/** Cancela órdenes abiertas (uso manual desde Settings, no automático). */
export async function cancelOpenOrders() {
  const open = await sql()<OrderRow[]>`select * from orders where broker = 'alpaca_paper' and status in ('submitted','accepted','partially_filled') and broker_order_id is not null`;
  for (const o of open) await cancelOrder(o.broker_order_id!);
  return open.length;
}

/**
 * Conciliación: la suma de posiciones internas de todos los participantes que operan en la cuenta
 * paper debe coincidir con las posiciones de Alpaca (cuenta dedicada al experimento).
 */
export async function reconcile() {
  const exp = await getCurrentExperiment();
  if (!exp || exp.status !== "active" || !flags.hasAlpaca()) return { status: "skipped" };
  const traders = (await getParticipants(exp.id)).filter((p) => p.kind !== "passive_benchmark");
  const internal = new Map<string, number>();
  for (const p of traders) {
    for (const [s, pos] of replayLedger(await getLedger(p.id)).positions) if (pos.qty > 0) internal.set(s, (internal.get(s) ?? 0) + pos.qty);
  }
  const broker = await getPositions();
  const bmap = new Map(broker.map((p) => [p.symbol, Number(p.qty)]));
  const diffs: { symbol: string; internal: number; broker: number }[] = [];
  for (const s of new Set([...internal.keys(), ...bmap.keys()])) {
    const a = internal.get(s) ?? 0;
    const b = bmap.get(s) ?? 0;
    if (Math.abs(a - b) > 1e-6) diffs.push({ symbol: s, internal: a, broker: b });
  }
  const status = diffs.length ? "mismatch" : "ok";
  const main = traders.find((p) => p.slug === "ai-main") ?? traders[0];
  await sql()`insert into reconciliations (participant_id, status, diffs, broker_snapshot)
    values (${main.id}, ${status}, ${sql().json(diffs as never)}, ${sql().json(broker.map((p) => ({ symbol: p.symbol, qty: p.qty, avg_entry_price: p.avg_entry_price })) as never)})`;
  return { status, diffs };
}

/**
 * Dividendos: actividades DIV de Alpaca. Se reparten entre participantes en proporción a sus
 * acciones internas sobre las acciones de la actividad (cuenta dedicada → suma = 100%).
 */
export async function syncDividends(sinceDate: string) {
  const exp = await getCurrentExperiment();
  if (!exp || exp.status !== "active" || !flags.hasAlpaca()) return { stored: 0 };
  const traders = (await getParticipants(exp.id)).filter((p) => p.kind !== "passive_benchmark");
  const books = new Map<string, ReturnType<typeof replayLedger>>();
  for (const p of traders) books.set(p.id, replayLedger(await getLedger(p.id)));
  const acts = await getActivities("DIV", `${sinceDate}T00:00:00Z`);
  let stored = 0;
  for (const a of acts) {
    if (!a.symbol || !a.net_amount || !a.qty) continue;
    for (const p of traders) {
      const q = books.get(p.id)!.positions.get(a.symbol)?.qty ?? 0;
      if (q <= 0) continue;
      const share = Math.min(1, q / Number(a.qty));
      const amount = Number(a.net_amount) * share;
      const r = await sql()`insert into ledger_entries (participant_id, entry_type, symbol, qty, price, amount, occurred_at, trade_date, external_ref, note)
        values (${p.id}, 'dividend', ${a.symbol}, null, ${a.per_share_amount ? Number(a.per_share_amount) : null}, ${amount},
          ${`${a.date ?? sinceDate}T16:00:00Z`}, ${a.date ?? sinceDate}, ${`div:${a.id}`}, ${`Dividendo Alpaca (proporción ${share.toFixed(4)})`})
        on conflict (participant_id, external_ref) do nothing`;
      stored += r.count;
    }
  }
  return { stored };
}
