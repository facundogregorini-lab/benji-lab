import "server-only";
import { sql } from "@/lib/db";
import { flags } from "@/lib/env";
import { getBroker } from "@/lib/brokers";
import { getCloses, getConfig, getCurrentExperiment, getLatestUniverse, getParticipants } from "@/lib/data/repo";
import { portfolioContext } from "@/lib/intelligence/context";
import { evaluateProposals } from "@/lib/risk/engine";
import { clientOrderId, turnoverLast30d } from "@/lib/experiment/analysis";
import { nyDate } from "@/lib/calendar/time";

/**
 * Orden manual de "Mi portfolio". Pasa por el MISMO motor de riesgo que la IA (límites por activo,
 * sector, posiciones, caja, turnover) para que la comparación sea justa. Se registra como decisión
 * inmutable con la nota del usuario como tesis. La ejecución la hace la rutina `execute` en Alpaca paper.
 * Diferencia documentada: el humano no está atado a la cadencia semanal de rebalanceo.
 */
export async function placeManualOrder(
  input: { participantId: string; symbol: string; targetWeight: number; note: string },
  actor: string,
) {
  const exp = await getCurrentExperiment();
  if (!exp) throw new Error("No existe experimento");
  const p = (await getParticipants(exp.id)).find((x) => x.id === input.participantId);
  if (!p || p.kind !== "human") throw new Error("Las órdenes manuales sólo aplican a tu cartera");
  const symbol = input.symbol.trim().toUpperCase();
  const target = Math.round(input.targetWeight * 10000) / 10000;
  if (!(target >= 0 && target <= 1)) throw new Error("Peso objetivo inválido");
  const note = input.note.trim().slice(0, 2000) || "Orden manual (sin nota)";

  const { config, version } = await getConfig(exp.id);
  const universe = await getLatestUniverse();
  if (!universe) throw new Error("Sin universo cargado: correr la rutina prepare");
  const sectorOf = new Map(universe.members.map((m) => [m.symbol, m.sector]));
  const today = nyDate();
  const portfolio = await portfolioContext(p.id, today, sectorOf);
  if (portfolio.total_value <= 0) throw new Error("La cartera no tiene capital (¿experimento iniciado?)");
  const closes = await getCloses([symbol, ...portfolio.positions.map((x) => x.symbol)], today, "raw");
  const price = closes.get(symbol);
  const current = portfolio.positions.find((x) => x.symbol === symbol);
  const curWeight = current?.weight ?? 0;
  const action = target > curWeight ? "buy" : target < curWeight ? "sell" : "hold";
  const paper = exp.status === "active" && config.execution_mode === "paper" && getBroker().isConfigured();
  const isMock = exp.is_mock;

  // Igual que la IA: con broker real (paper) se consulta si el activo es negociable y fraccionable.
  const asset = paper ? await getBroker().getAsset(symbol) : { tradable: true, fractionable: true };
  if (paper && !asset?.tradable) throw new Error(`${symbol} no es negociable en ${getBroker().label}`);
  const fractionable = asset?.fractionable ?? false;

  return sql().begin(async (tx) => {
    const [run] = await tx<{ id: string }[]>`
      insert into agent_runs (experiment_id, participant_id, run_type, trading_date, status, is_mock, dry_run, model_requested, prompt_version, agent_config, settings_version, finished_at)
      values (${exp.id}, ${p.id}, 'manual', ${today}, 'succeeded', ${isMock}, ${!paper}, 'human', 'manual', ${tx.json({ actor })}, ${version}, now())
      returning id`;
    const [d] = await tx<{ id: string }[]>`
      insert into decisions (run_id, participant_id, trading_date, symbol, action, target_weight, current_weight, reference_price, reference_price_as_of,
        thesis, uncertainty, risks, horizon, invalidation_conditions, sources, is_mock, dry_run)
      values (${run.id}, ${p.id}, ${today}, ${symbol}, ${action}, ${target}, ${Math.round(curWeight * 1e6) / 1e6}, ${price?.close ?? null},
        ${price ? `${price.date}T21:00:00Z` : null}, ${note}, 'medium', ${tx.json([])}, 'manual', ${tx.json([])},
        ${tx.json([{ type: "user", ref: actor }])}, ${isMock}, ${!paper})
      returning id`;
    const prices = new Map<string, number>([...closes].map(([s, c]) => [s, c.close]));
    const risk = evaluateProposals(
      { cash: portfolio.cash, holdings: portfolio.positions.map((x) => ({ symbol: x.symbol, qty: x.qty ?? 0, price: x.price ?? 0, sector: x.sector })) },
      [{ decisionId: d.id, symbol, action, targetWeight: target, extraordinary: false }],
      {
        config: config.risk,
        universe: new Map(universe.members.map((m) => [m.symbol, { sector: m.sector }])),
        prices,
        isScheduledRebalance: true,
        killSwitch: config.kill_switch || flags.hardKillSwitch(),
        agentEnabled: true,
        budgetExceeded: false,
        turnover30d: await turnoverLast30d(p.id, portfolio.total_value),
        fractionable: () => fractionable,
      },
    );
    const ev = risk.evaluations[0];
    const [re] = await tx<{ id: string }[]>`
      insert into risk_evaluations (decision_id, run_id, settings_version, approved, side, proposed_notional, approved_notional, approved_qty, reasons, checks)
      values (${d.id}, ${run.id}, ${version}, ${ev.approved}, ${ev.side}, ${Math.round(ev.proposedNotional * 100) / 100},
        ${ev.order?.notional ?? null}, ${ev.order?.qty ?? null}, ${tx.json(ev.reasons as never)}, ${tx.json(ev.checks as never)})
      returning id`;
    if (ev.order) {
      const o = ev.order;
      const byQty = o.side === "sell" || !fractionable;
      await tx`insert into orders (experiment_id, participant_id, decision_id, risk_evaluation_id, client_order_id, broker, symbol, side,
          notional, qty, reference_price, status, is_mock, origin, note)
        values (${exp.id}, ${p.id}, ${d.id}, ${re.id}, ${clientOrderId(d.id, o.side)}, ${paper ? getBroker().id : "dry_run"},
          ${o.symbol}, ${o.side}, ${byQty ? null : o.notional}, ${byQty ? o.qty : null}, ${o.price}, ${paper ? "pending" : "dry_run"}, ${isMock}, 'manual', ${note})`;
    }
    return { approved: ev.approved, reasons: ev.reasons, order: ev.order ?? null, paper };
  });
}
