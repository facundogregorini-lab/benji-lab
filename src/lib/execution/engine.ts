import "server-only";
import { randomUUID } from "node:crypto";
import { sql, logError } from "@/lib/db";
import { flags } from "@/lib/env";
import { getConfig, getCurrentExperiment, getLedger, getParticipants, getLatestUniverse, type Participant } from "@/lib/data/repo";
import { replayLedger } from "@/lib/portfolio/ledger";
import { getBroker, BrokerRejection, type BrokerAdapter, type BrokerOrder } from "@/lib/brokers";
import { sleep } from "@/lib/http";
import { executionRisk,hasDelegation } from "@/lib/experiment/risk-policy";
import {executeInternal,reconcileInternal} from "./internal-paper";
import { configForAgent,eligibleAgents,isInternalAgent } from "@/lib/experiment/agent-routing";
import { withParticipantAccount } from "@/lib/experiment/agent-accounts";
import { getAccount,listOrders } from "@/lib/integrations/alpaca/trading";
import { nyDate } from "@/lib/calendar/time";
import { getLatestTrades } from "@/lib/integrations/alpaca/data";
import { executionBuyCheck, isFreshExecutionPrice, type ExecutionHolding } from "@/lib/risk/execution-check";

/**
 * Motor de ejecución. Separado del análisis: sólo envía órdenes que el motor de riesgo aprobó y
 * que quedaron en estado 'pending'. Garantías:
 *  - Sólo paper trading: el motor habla con un BrokerAdapter (src/lib/brokers) y el registro rechaza
 *    cualquier adaptador que no sea "paper". Cambiar de broker no toca este archivo.
 *  - Idempotencia: client_order_id determinístico; antes de enviar se consulta si ya existe.
 *  - Ventas antes que compras; las compras se verifican contra el efectivo INTERNO del experimento
 *    (nunca contra el buying power de la cuenta del broker).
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
  effective_risk?:unknown;
  original_risk?:unknown;
  origin?:string;
}

const TERMINAL = new Set(["filled", "canceled", "expired", "rejected", "failed"]);

async function killSwitchOn(experimentId: string): Promise<boolean> {
  if (flags.hardKillSwitch()) return true;
  const { config } = await getConfig(experimentId);
  return config.kill_switch;
}

async function event(orderId: string, status: string, payload: unknown) {
  await sql()`insert into order_events (order_id, status, payload) values (${orderId}, ${status}, ${sql().json((payload ?? null) as never)})`;
}

/** Aplica el estado del broker a la orden local y, si es terminal con ejecución, registra el fill en el ledger. */
export async function applyBrokerState(order: OrderRow, b: BrokerOrder, commissionBps: number) {
  const status = b.status;
  const filledQty = b.filledQty;
  const avg = b.filledAvgPrice;
  const slip = avg && order.reference_price ? ((avg - order.reference_price) / order.reference_price) * 1e4 * (order.side === "buy" ? 1 : -1) : null;
  const commission = avg ? (filledQty * avg * commissionBps) / 1e4 : 0;
  // Serialize updates and commit the broker status together with its ledger entry.
  await sql().begin(async (tx) => {
    const [current] = await tx<{ status: string }[]>`select status from orders where id = ${order.id} for update`;
    if (!current || TERMINAL.has(current.status)) return;
    await tx`update orders set status = ${status}, broker_order_id = ${b.id}, filled_qty = ${filledQty}, filled_avg_price = ${avg},
        filled_at = ${b.filledAt}, slippage_bps = ${slip}, commission = ${commission}, raw = ${tx.json(b.raw as never)}, updated_at = now()
      where id = ${order.id}`;
    if (status !== current.status) await tx`insert into order_events (order_id, status, payload) values (${order.id}, ${status}, ${tx.json({ filled_qty: filledQty, avg })})`;
  
    if (TERMINAL.has(status) && filledQty > 0 && avg) {
      const gross = filledQty * avg;
      const amount = order.side === "buy" ? -(gross + commission) : gross - commission;
      await tx`insert into ledger_entries (participant_id, entry_type, symbol, qty, price, amount, occurred_at, trade_date, order_id, external_ref, note)
        values (${order.participant_id}, ${order.side}, ${order.symbol}, ${order.side === "buy" ? filledQty : -filledQty}, ${avg}, ${amount},
          ${b.filledAt ?? new Date().toISOString()}, ${nyDate(new Date(b.filledAt ?? Date.now()))}, ${order.id}, ${`fill:${b.id}`},
          ${commission ? `Comisión simulada ${commissionBps} bps` : null})
        on conflict (participant_id, external_ref) do nothing`;
    }
  });
  return status;
}

async function submitOne(broker: BrokerAdapter, order: OrderRow, availableCash: number | null): Promise<{ submitted: boolean; reason?: string }> {
  // Idempotencia: ¿ya existe en el broker con este client_order_id?
  const existing = await broker.getOrderByClientId(order.client_order_id);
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
    const b = await broker.submitMarketOrder({
      symbol: order.symbol,
      side: order.side,
      clientOrderId: order.client_order_id,
      notional: order.notional ?? undefined,
      qty: order.notional == null ? (order.qty ?? undefined) : undefined,
    });
    await sql()`update orders set broker_order_id = ${b.id}, status = 'submitted', submitted_at = now(), raw = ${sql().json(b.raw as never)}, updated_at = now() where id = ${order.id}`;
    await event(order.id, "submitted", { broker_status: b.brokerStatus });
    return { submitted: true };
  } catch (e) {
    // Si la respuesta se perdió pero la orden llegó, la próxima pasada la recupera por client_order_id.
    const msg = (e as Error).message;
    const definitive = e instanceof BrokerRejection && e.definitive;
    await sql()`update orders set status = ${definitive ? "rejected" : "pending"}, error = ${msg}, updated_at = now() where id = ${order.id}`;
    await event(order.id, definitive ? "rejected" : "submit_error", { error: msg });
    return { submitted: false, reason: msg };
  }
}

/** Sincroniza órdenes abiertas con el broker. */
async function syncParticipantOrders(participantId:string,commissionBps: number, broker: BrokerAdapter = getBroker()) {
  const open = await sql()<OrderRow[]>`
    select * from orders where participant_id=${participantId} and broker = ${broker.id} and status in ('submitted','accepted','partially_filled')`;
  for (const o of open) {
    try {
      const b = o.broker_order_id ? await broker.getOrder(o.broker_order_id) : await broker.getOrderByClientId(o.client_order_id);
      if (b) await applyBrokerState(o, b, commissionBps);
    } catch (e) {
      await logError("execution.sync", e, { order: o.id });
    }
  }
  return open.length;
}

export async function syncOpenOrders(commissionBps:number) {
  const exp=await getCurrentExperiment(); if(!exp)return 0;
  const {config}=await getConfig(exp.id);
  let total=0;
  for(const p of eligibleAgents(await getParticipants(exp.id),config,nyDate())){
    if(isInternalAgent(p,config))continue;
    try{total+=await withParticipantAccount(p,config,()=>syncParticipantOrders(p.id,commissionBps));}
    catch(e){await logError("sync.agent",e,{participant:p.id});}
  }
  return total;
}

async function waitForFills(participantId:string,broker: BrokerAdapter, ids: string[], commissionBps: number, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await syncParticipantOrders(participantId,commissionBps, broker);
    const pending = await sql()<{ n: number }[]>`select count(*)::int as n from orders where id = any(${ids}) and status in ('submitted','accepted','partially_filled')`;
    if (pending[0].n === 0) return true;
    await sleep(3000);
  }
  return false;
}

export async function executePendingOrders(tradingDate: string) {
  if (flags.hardKillSwitch()) return { skipped: "Kill switch global activo" };
  const token = randomUUID();
  const lock = await sql()`insert into data_cache (key,value,source,expires_at)
    values ('lock:paper-execution', ${sql().json({token})}, 'execution-lock', now()+interval '15 minutes')
    on conflict (key) do update set value=excluded.value, expires_at=excluded.expires_at
    where data_cache.expires_at < now() returning key`;
  if (!lock.length) return { skipped: "Otra ejecución paper en curso" };
  try { return await executePendingOrdersLocked(tradingDate); }
  finally {
    await sql()`update data_cache set expires_at=now() where key='lock:paper-execution' and value->>'token'=${token}`;
  }
}

async function executePendingOrdersLocked(tradingDate: string) {
  const exp = await getCurrentExperiment();
  if (!exp || exp.status !== "active" || !exp.start_date || tradingDate < exp.start_date || tradingDate !== nyDate()) return { skipped: "Experimento no activo en la sesión actual" };
  const broker = getBroker();
  if (!broker.isConfigured()) return { skipped: `Sin credenciales de ${broker.label}` };
  const { config } = await getConfig(exp.id);
  if (config.execution_mode !== "paper") return { skipped: "Modo dry-run: no se envían órdenes" };

  // Órdenes de días anteriores que nunca se enviaron: expiran (no se arrastran decisiones viejas).
  await sql()`update orders set status = 'expired', error = 'No ejecutada en su sesión', updated_at = now()
    where broker = ${broker.id} and status = 'pending' and (created_at at time zone 'America/New_York')::date < ${tradingDate}
      and decision_id in (select id from decisions where trading_date < ${tradingDate})`;

  const clock = await broker.getClock();
  if (!clock.isOpen) return { skipped: "Mercado cerrado" };

  const traders=eligibleAgents(await getParticipants(exp.id),config,tradingDate);
  const out:Record<string,unknown>={};
  for(const p of traders){
    try{
      out[p.slug]=isInternalAgent(p,config)?await executeInternal(p,tradingDate):await withParticipantAccount(p,config,async()=>{
        const local=configForAgent(p,config);
        await syncParticipantOrders(p.id,local.simulated_commission_bps,broker);
        const check=await reconcileParticipant(p,broker);
        if(check.status!=="ok")return {skipped:"Conciliación de la cuenta no válida"};
        return executeFor(broker,exp.id,p.id,tradingDate,local);
      });
    }catch(e){await logError("execution.agent",e,{participant:p.id});out[p.slug]={error:"Cuenta no disponible o ejecución fallida"};}
  }
  return out;
}

async function executeFor(broker: BrokerAdapter, experimentId: string, participantId: string, tradingDate: string, config: Awaited<ReturnType<typeof getConfig>>["config"]) {
  await syncParticipantOrders(participantId,config.simulated_commission_bps,broker);
  const unresolved = await sql()`select 1 from orders where participant_id = ${participantId} and status in ('submitted','accepted','partially_filled') limit 1`;
  if (unresolved.length) return { submitted: 0, skipped: "Órdenes anteriores todavía sin conciliar" };
  // Órdenes de la IA: sólo las de decisiones de hoy. Manuales: las creadas hoy (hora NY).
  const pending = await sql()<OrderRow[]>`
    select o.*,ar.agent_config->'effective_risk' as effective_risk,sv.config->'risk' as original_risk from orders o left join decisions d on d.id = o.decision_id left join agent_runs ar on ar.id = d.run_id left join settings_versions sv on sv.experiment_id=ar.experiment_id and sv.version=ar.settings_version
    where o.participant_id = ${participantId} and o.broker = ${broker.id} and o.status = 'pending' and not o.is_mock
      and ((o.origin = 'agent' and d.trading_date = ${tradingDate} and ar.status='succeeded' and ar.output_valid is true and not ar.dry_run and not ar.is_mock)
        or (o.origin = 'manual' and (o.created_at at time zone 'America/New_York')::date = ${tradingDate}))
    order by case when o.side = 'sell' then 0 else 1 end, o.created_at`;
  if (!pending.length) return { submitted: 0 };

  const result = { submitted: 0, rejected: 0, killSwitch: false };
  const sells = pending.filter((o) => o.side === "sell");
  const buys = pending.filter((o) => o.side === "buy");

  const preSellBook = replayLedger(await getLedger(participantId));
  const availableQty = new Map([...preSellBook.positions].map(([symbol, position]) => [symbol, position.qty]));
  for (const o of sells) {
    if (await killSwitchOn(experimentId)) {
      result.killSwitch = true;
      break;
    }
    if (o.qty == null || o.qty <= 0 || o.qty > (availableQty.get(o.symbol) ?? 0) + 1e-9) {
      await event(o.id, "deferred", { reason: "INSUFFICIENT_SETTLED_POSITION" });
      continue;
    }
    const r = await submitOne(broker, o, null);
    if (r.submitted) {
      result.submitted++;
      availableQty.set(o.symbol, (availableQty.get(o.symbol) ?? 0) - o.qty);
    } else result.rejected++;
  }
  if (sells.length && !(await waitForFills(participantId,broker, sells.map((s) => s.id), config.simulated_commission_bps, 90_000))) return { ...result, skipped: "Ventas aún pendientes" };
  if (!buys.length || result.killSwitch) return result;

  // Conservative live marks and reserved projected exposures, separate from the agent's historical marks.
  const book = replayLedger(await getLedger(participantId));
  const universe = await getLatestUniverse();
  const sectors = new Map((universe?.members ?? []).map(m => [m.symbol, m.sector]));
  const openPositions = [...book.positions.values()].filter(p => p.qty > 0);
  const symbols = [...new Set([...openPositions.map(p => p.symbol), ...buys.map(o => o.symbol)])];
  let quotes: Awaited<ReturnType<typeof getLatestTrades>>;
  try { quotes = await getLatestTrades(symbols); }
  catch {
    for (const o of buys) await event(o.id, "deferred", { reason: "MARKET_DATA_UNAVAILABLE" });
    return { ...result, skipped: "Cotizaciones no disponibles" };
  }
  const fresh = (symbol: string) => isFreshExecutionPrice(quotes[symbol]?.p, quotes[symbol]?.t, Date.now());
  if (openPositions.some(p => !fresh(p.symbol))) {
    for (const o of buys) await event(o.id, "deferred", { reason: "STALE_PORTFOLIO_MARK" });
    return { ...result, skipped: "Cotizaciones de cartera vencidas" };
  }
  const holdings: ExecutionHolding[] = openPositions.map(p => ({ symbol: p.symbol, value: p.qty * quotes[p.symbol].p, sector: sectors.get(p.symbol) ?? "Unknown" }));
  const account=await getAccount();
  if(account.status!=="ACTIVE"||account.account_blocked||account.trading_blocked||!Number.isFinite(Number(account.cash))||Number(account.cash)<0)return {...result,skipped:"Cuenta paper no operativa"};
  let available = Math.min(book.cash,Number(account.cash));

  for (const o of buys) {
    if (result.killSwitch || (await killSwitchOn(experimentId))) {
      result.killSwitch = true;
      break;
    }
    if (!fresh(o.symbol) || openPositions.some(p => !fresh(p.symbol))) {
      await event(o.id, "deferred", { reason: "STALE_EXECUTION_MARK" });
      continue;
    }
    const price = quotes[o.symbol].p;
    const amount = o.notional ?? (o.qty ?? 0) * price * 1.02;
    const fee = amount * config.simulated_commission_bps / 1e4;
    const sector = sectors.get(o.symbol) ?? "Unknown";
    let limits=config.risk;
    try {
      if(o.origin==="agent") {
        if(!o.effective_risk && (!o.original_risk || hasDelegation(o.original_risk as typeof config.risk))) throw Error("Missing authorized policy");
        limits=executionRisk(config.risk,o.effective_risk??o.original_risk);
      }
    } catch { await event(o.id,"deferred",{reason:"INVALID_RISK_POLICY"}); continue; }
    const reason = executionBuyCheck({ holdings, symbol: o.symbol, sector, cash: available, amount, fee, limits });
    if (reason) {
      await event(o.id, "deferred", { reason, mark: price, mark_at: quotes[o.symbol].t });
      continue;
    }
    const r = await submitOne(broker, { ...o, reference_price: price }, available);
    if (r.submitted) {
      result.submitted++;
      available -= amount + fee;
      holdings.push({ symbol: o.symbol, value: amount, sector });
    } else result.rejected++;
  }
  if (buys.length) await waitForFills(participantId,broker, buys.map((b) => b.id), config.simulated_commission_bps, 60_000);
  return result;
}

/** Cancel only local orders in their verified dedicated paper account. */
export async function cancelOpenOrders() {
  const exp=await getCurrentExperiment(); if(!exp)return 0;
  const {config}=await getConfig(exp.id);
  let total=0;
  for(const p of eligibleAgents(await getParticipants(exp.id),config,nyDate())){
    if(isInternalAgent(p,config)){const r=await sql()`update orders set status='canceled',updated_at=now() where participant_id=${p.id} and broker='internal_paper' and status='pending'`;total+=r.count;continue;}
    total+=await withParticipantAccount(p,config,async()=>{
      const broker=getBroker();
      const open=await sql()<OrderRow[]>`select * from orders where participant_id=${p.id} and broker=${broker.id} and status in ('submitted','accepted','partially_filled') and broker_order_id is not null`;
      for(const o of open)await broker.cancelOrder(o.broker_order_id!);
      return open.length;
    });
  }
  return total;
}
async function reconcileParticipant(p:Participant,broker:BrokerAdapter){
 const internal=new Map<string,number>();
 for(const [s,pos] of replayLedger(await getLedger(p.id)).positions)if(pos.qty>0)internal.set(s,pos.qty);
 const positions=await broker.getPositions();
 const bmap=new Map(positions.map(p=>[p.symbol,p.qty]));
 const diffs:{symbol:string;internal:number;broker:number}[]=[];
 for(const s of new Set([...internal.keys(),...bmap.keys()])){
  const a=internal.get(s)??0,b=bmap.get(s)??0;
  if(Math.abs(a-b)>1e-6)diffs.push({symbol:s,internal:a,broker:b});
 }
 // Untracked orders must never consume the dedicated paper account's balance.
 const brokerOpen=await listOrders({status:"open"});
 const local=await sql()< {client_order_id:string}[]>`select client_order_id from orders where participant_id=${p.id} and status in ('pending','submitted','accepted','partially_filled')`;
 const known=new Set(local.map(o=>o.client_order_id));
 const unknown=brokerOpen.filter(o=>!known.has(o.client_order_id)).length;
 const status=diffs.length||unknown?"mismatch":"ok";
 await sql()`insert into reconciliations(participant_id,status,diffs,broker_snapshot) values(${p.id},${status},${sql().json(diffs as never)},${sql().json({broker:broker.id,positions,unknown_orders:unknown} as never)})`;
 return {status,diffs,unknown};
}
export async function reconcile(){
 const exp=await getCurrentExperiment();
 if(!exp||exp.status!=="active"||!getBroker().isConfigured())return {status:"skipped"};
 const {config}=await getConfig(exp.id);
 const results:Record<string,unknown>={};let ok=true;
 const parts=eligibleAgents(await getParticipants(exp.id),config,nyDate());
 for(const p of parts){
  try{const r=isInternalAgent(p,config)?await reconcileInternal(p):await withParticipantAccount(p,config,()=>reconcileParticipant(p,getBroker()));results[p.slug]=r;if(r.status!=="ok")ok=false;}
  catch(e){ok=false;await logError("reconcile.agent",e,{participant:p.id});results[p.slug]={status:"error"};}
 }
 return {status:ok&&parts.length?"ok":"mismatch",results};
}
/** A dedicated account's dividend activity belongs exclusively to its participant.
 * Alpaca paper may not provide dividends; absence is not an invented cash flow.
 */
export async function syncDividends(sinceDate:string){
 const exp=await getCurrentExperiment();
 if(!exp||exp.status!=="active")return {stored:0};
 const {config}=await getConfig(exp.id);let stored=0;
 for(const p of eligibleAgents(await getParticipants(exp.id),config,nyDate())){
  if(isInternalAgent(p,config))continue;
  try{stored+=await withParticipantAccount(p,config,async()=>{
    const broker=getBroker(),acts=await broker.getDividends(sinceDate);let count=0;
    for(const a of acts){
      if(!p.start_date||a.date<p.start_date||!Number.isFinite(a.netAmount)||a.netAmount<=0)continue;
      const r=await sql()`insert into ledger_entries(participant_id,entry_type,symbol,qty,price,amount,occurred_at,trade_date,external_ref,note)
       values(${p.id},'dividend',${a.symbol},null,${a.perShare},${a.netAmount},${a.date+"T16:00:00Z"},${a.date},${"div:"+broker.id+":"+a.id},'Dividendo informado por cuenta paper dedicada')
       on conflict(participant_id,external_ref) do nothing`;
      count+=r.count;
    }return count;
  });}catch(e){await logError("dividend.agent",e,{participant:p.id});}
 }
 return {stored};
}
