import "server-only";
import { sql } from "@/lib/db";
import { aiCostTotal, getCloses, getCurrentExperiment, getLedger, getParticipants, getSnapshots, type Participant } from "@/lib/data/repo";
import { replayLedger, valueBook } from "./ledger";
import { summarize, hitRate } from "@/lib/metrics/performance";
import { env } from "@/lib/env";
import { decisionHistory } from "@/lib/intelligence/context";
import { addDays, daysBetween } from "@/lib/calendar/time";

/**
 * Snapshot diario post-cierre. Cartera IA: ledger interno valuado a cierres reales (raw).
 * Control SPY: USD 10.000 invertidos a la apertura del día de inicio, con dividendos
 * reinvertidos (barras ajustadas 'all' de Alpaca):  V(t) = C · AdjClose(t) / AdjOpen(t0),
 * donde AdjOpen(t0) = Open_raw(t0) · AdjClose(t0) / Close_raw(t0).
 */
export async function recordSnapshots(date: string, verifiedSlugs?:Set<string>) {
  const exp = await getCurrentExperiment();
  if (!exp || exp.status !== "active" || !exp.start_date || date < exp.start_date) return { skipped: "Experimento no activo" };
  const parts = await getParticipants(exp.id);
  const out: Record<string, unknown> = {};
  for (const p of parts) {
    if (p.start_date && date < p.start_date) continue;
    if (verifiedSlugs&&p.kind!=="passive_benchmark"&&!verifiedSlugs.has(p.slug)){out[p.slug]={skipped:"Cuenta sin conciliación válida"};continue;}
    out[p.slug] = p.kind === "passive_benchmark" ? await snapshotBenchmark(p, exp.start_date, date) : await snapshotAi(p, date);
  }
  return out;
}

async function prevValue(participantId: string, date: string) {
  const r = await sql()<{ total_value: number }[]>`select total_value from portfolio_snapshots where participant_id = ${participantId} and date < ${date} order by date desc limit 1`;
  return r[0]?.total_value ?? null;
}

async function upsertSnapshot(p: Participant, date: string, s: { total: number; cash: number; positionsValue: number; positions: unknown; realized: number; unrealized: number; dividends: number; fees: number; aiCost: number; pricesAsOf: string; source: string; isMock: boolean }) {
  const prev = await prevValue(p.id, date);
  const base = prev ?? (p.start_date === date ? p.initial_capital : null);
  const daily = base && base > 0 ? s.total / base - 1 : null;
  await sql()`insert into portfolio_snapshots (participant_id, date, total_value, cash, positions_value, positions, realized_pl, unrealized_pl,
      dividends_cum, fees_cum, ai_cost_cum, daily_return, prices_as_of, price_source, is_mock)
    values (${p.id}, ${date}, ${s.total}, ${s.cash}, ${s.positionsValue}, ${sql().json(s.positions as never)}, ${s.realized}, ${s.unrealized},
      ${s.dividends}, ${s.fees}, ${s.aiCost}, ${daily}, ${s.pricesAsOf}, ${s.source}, ${s.isMock})
    on conflict (participant_id, date) do update set total_value = excluded.total_value, cash = excluded.cash, positions_value = excluded.positions_value,
      positions = excluded.positions, realized_pl = excluded.realized_pl, unrealized_pl = excluded.unrealized_pl, dividends_cum = excluded.dividends_cum,
      fees_cum = excluded.fees_cum, ai_cost_cum = excluded.ai_cost_cum, daily_return = excluded.daily_return, prices_as_of = excluded.prices_as_of,
      price_source = excluded.price_source, created_at = now()`;
  return { total: s.total, daily };
}

async function snapshotAi(p: Participant, date: string) {
  const book = replayLedger(await getLedger(p.id, date));
  const open = [...book.positions.values()].filter((x) => x.qty > 0).map((x) => x.symbol);
  const closes = await getCloses(open, date, "raw");
  const stale = [...closes.values()].filter((c) => c.date !== date);
  if (closes.size !== open.length || stale.length) return { skipped: "Faltan cierres de la sesión para posiciones abiertas" };
  const v = valueBook(book, new Map([...closes].map(([s, c]) => [s, c.close])));
  const pricesAsOf = [...closes.values()].reduce((m, c) => (c.date < m ? c.date : m), date);
  return upsertSnapshot(p, date, {
    total: v.totalValue,
    cash: book.cash,
    positionsValue: v.positionsValue,
    positions: v.rows,
    realized: book.realizedPl,
    unrealized: v.unrealizedPl,
    dividends: book.dividends,
    fees: book.fees,
    aiCost: await aiCostTotal(p.id, date),
    pricesAsOf,
    source: stale.length ? `alpaca raw (precios previos para ${stale.length} símbolos)` : "alpaca raw close",
    isMock: false,
  });
}

async function snapshotBenchmark(p: Participant, start: string, date: string) {
  const sym = p.benchmark_symbol ?? "SPY";
  const [rawStart] = await sql()<{ open: number; close: number }[]>`select open, close from price_bars where symbol = ${sym} and adjustment = 'raw' and date = ${start} and not is_mock`;
  const [adjStart] = await sql()<{ close: number }[]>`select close from price_bars where symbol = ${sym} and adjustment = 'all' and date = ${start} and not is_mock`;
  const [adjNow] = await sql()<{ close: number; date: string }[]>`select close, date from price_bars where symbol = ${sym} and adjustment = 'all' and date <= ${date} and not is_mock order by date desc limit 1`;
  const [rawNow] = await sql()<{ close: number }[]>`select close from price_bars where symbol = ${sym} and adjustment = 'raw' and date <= ${date} order by date desc limit 1`;
  if (!rawStart || !adjStart || !adjNow || !rawNow || adjNow.date !== date) return { skipped: `Faltan barras de ${sym} para ${start}/${date}` };
  const adjOpen0 = rawStart.open * (adjStart.close / rawStart.close);
  const total = p.initial_capital * (adjNow.close / adjOpen0);
  return upsertSnapshot(p, date, {
    total,
    cash: 0,
    positionsValue: total,
    positions: [{ symbol: sym, units_equivalent: total / rawNow.close, price: rawNow.close, weight: 1, method: "total_return_adjusted_all" }],
    realized: 0,
    unrealized: total - p.initial_capital,
    dividends: 0,
    fees: 0,
    aiCost: 0,
    pricesAsOf: adjNow.date,
    source: "alpaca adjusted=all (rendimiento total)",
    isMock: false,
  });
}

export async function experimentSeries() {
  const exp = await getCurrentExperiment();
  if (!exp) return null;
  const parts = await getParticipants(exp.id);
  const series = [];
  for (const p of parts) series.push({ participant: p, snapshots: (await getSnapshots(p.id)).filter((s) => exp.is_mock || !s.is_mock) });
  const bm = series.find((s) => s.participant.kind === "passive_benchmark")!;
  const ai = series.find((s) => s.participant.slug === "ai-main") ?? series.find((s) => s.participant.kind === "ai_agent")!;
  return { exp, series, ai: ai.participant, bm: bm.participant, aiS: ai.snapshots, bmS: bm.snapshots };
}

/** Informe mensual: rendimiento, errores, costos y aprendizajes (revisiones de tesis del mes). */
export async function generateMonthlyReport(month: string) {
  const data = await experimentSeries();
  if (!data || data.exp.status !== "active") return { skipped: "Experimento no activo" };
  const { exp, ai, aiS, bmS } = data;
  const inMonth = (d: string) => d.startsWith(month);
  const prevAi = aiS.filter((s) => s.date < `${month}-01`).at(-1);
  const prevBm = bmS.filter((s) => s.date < `${month}-01`).at(-1);
  const aiM = [...(prevAi ? [prevAi] : []), ...aiS.filter((s) => inMonth(s.date))].map((s) => ({ date: s.date, value: s.total_value }));
  const bmM = [...(prevBm ? [prevBm] : []), ...bmS.filter((s) => inMonth(s.date))].map((s) => ({ date: s.date, value: s.total_value }));
  const rf = env().RISK_FREE_RATE_ANNUAL ?? 0;
  const month_ = summarize(aiM, bmM, rf);
  const sinceStart = summarize(aiS.map((s) => ({ date: s.date, value: s.total_value })), bmS.map((s) => ({ date: s.date, value: s.total_value })), rf);

  const [costs] = await sql()<{ cost: number; runs: number; tokens: number }[]>`
    select coalesce(sum(cost_usd),0) as cost, count(distinct run_id)::int as runs, coalesce(sum(input_tokens + output_tokens),0)::bigint as tokens
    from ai_usage where participant_id = ${ai.id} and not is_mock and to_char(occurred_at at time zone 'America/New_York','YYYY-MM') = ${month}`;
  const failures = await sql()<{ status: string; n: number }[]>`
    select status, count(*)::int as n from agent_runs where participant_id = ${ai.id} and to_char(trading_date,'YYYY-MM') = ${month} group by status`;
  const rejections = await sql()<{ code: string; n: number }[]>`
    select r->>'code' as code, count(*)::int as n from risk_evaluations re join decisions d on d.id = re.decision_id,
      jsonb_array_elements(re.reasons) r
    where d.participant_id = ${ai.id} and not d.dry_run and to_char(d.trading_date,'YYYY-MM') = ${month} group by 1 order by 2 desc`;
  const orders = await sql()<{ status: string; n: number; slip: number | null }[]>`
    select status, count(*)::int as n, avg(slippage_bps) as slip from orders where participant_id = ${ai.id} and broker <> 'dry_run'
      and to_char(created_at at time zone 'America/New_York','YYYY-MM') = ${month} group by status`;
  const errors = await sql()<{ n: number }[]>`select count(*)::int as n from error_logs where to_char(at at time zone 'America/New_York','YYYY-MM') = ${month}`;
  const lessons = await sql()<{ symbol: string; verdict: string; explanation: string; lesson: string | null }[]>`
    select symbol, verdict, explanation, lesson from thesis_reviews where participant_id = ${ai.id} and to_char(created_at at time zone 'America/New_York','YYYY-MM') = ${month}
    order by created_at`;
  // Tasa de acierto: compras aprobadas con ≥ 20 días de antigüedad, rendimiento total vs SPY desde la decisión.
  const monthEnd = addDays(`${month}-01`, 40).slice(0, 8) + "01";
  const lastDay = addDays(monthEnd, -1);
  const outcomes = (await decisionHistory(ai.id, lastDay, { limit: 200 }))
    .filter((d) => d.action === "buy" && d.risk_approved && d.outcome_since_decision.excess != null && daysBetween(d.date, lastDay) >= 20)
    .map((d) => ({ excess: d.outcome_since_decision.excess as number }));

  const participants = data.series
    .filter((x) => x.participant.kind !== "passive_benchmark")
    .map((x) => {
      const pm = x.snapshots.filter((s) => inMonth(s.date) || s.date === x.snapshots.filter((q) => q.date < `${month}-01`).at(-1)?.date);
      const sm = summarize(pm.map((q) => ({ date: q.date, value: q.total_value })), bmM, rf);
      return { slug: x.participant.slug, name: x.participant.display_name, model: x.participant.model, return_month: sm.cumulativeReturn, excess_month: sm.excessReturn };
    });
  const content = {
    month,
    participants,
    generated_at: new Date().toISOString(),
    performance_month: month_,
    performance_since_start: sinceStart,
    ai_costs: { usd: Number(costs.cost), runs: costs.runs, tokens: Number(costs.tokens) },
    net_of_ai_cost_since_start: aiS.length ? aiS.at(-1)!.total_value - aiS.at(-1)!.ai_cost_cum : null,
    runs_by_status: failures,
    risk_rejections_by_code: rejections,
    orders_by_status: orders,
    error_log_entries: errors[0].n,
    thesis_reviews: lessons,
    hit_rate: hitRate(outcomes),
    caveat: "Muestra corta: las métricas ajustadas por riesgo son preliminares y no constituyen evidencia estadística de alpha.",
  };
  await sql()`insert into reports (experiment_id, kind, period, content) values (${exp.id}, 'monthly', ${month}, ${sql().json(content as never)})
    on conflict (experiment_id, kind, period) do update set content = excluded.content, created_at = now()`;
  return { month, ok: true };
}
