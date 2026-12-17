import "server-only";
import { sql, logError } from "@/lib/db";
import { flags } from "@/lib/env";
import { calendarAround, tradingDayInfo } from "@/lib/calendar/market";
import { isFirstTradingDayOfMonth, previousTradingDay } from "@/lib/calendar/schedule";
import { addDays, monthOf, nyDate, nyMinutes, parseHHMM } from "@/lib/calendar/time";
import { getConfig, getCurrentExperiment, getLedger, getParticipants } from "@/lib/data/repo";
import { refreshFundamentals, refreshIdentifiers, refreshMacro, refreshNews, refreshPrices, refreshUniverse } from "@/lib/intelligence/refresh";
import { captureRalliesResearch, captureRalliesBenchmark } from "@/lib/intelligence/sources/rallies";
import { buildScreen } from "@/lib/intelligence/context";
import { selectCandidates } from "@/lib/intelligence/screen";
import { runAnalysis } from "@/lib/experiment/analysis";
import { summarizeAgentOutcomes } from "@/lib/agent/execution-outcomes";
import { ensureExperiment } from "@/lib/experiment/lifecycle";
import { executePendingOrders, reconcile, syncDividends, syncOpenOrders } from "@/lib/execution/engine";
import { generateMonthlyReport, recordSnapshots } from "@/lib/portfolio/snapshots";
import { replayLedger } from "@/lib/portfolio/ledger";

/**
 * Rutinas (America/New_York). Cada cron de Vercel corre una vez por día hábil en UTC; el handler
 * verifica el calendario bursátil y la hora en NY, y garantiza una sola ejecución por día con job_runs.
 *  - prepare  (antes de la apertura): universo, precios hasta el cierre previo, fundamentales, noticias, macro.
 *  - analyze  (antes/alrededor de la apertura): análisis diario o semanal (rebalanceo) → riesgo → órdenes pendientes.
 *  - execute  (durante la rueda): envía órdenes aprobadas, sincroniza fills.
 *  - close    (después del cierre): precios del día, snapshots IA + SPY, conciliación, dividendos.
 *  - monthly  (primer día hábil del mes): informe del mes anterior.
 */
export type JobName = "prepare" | "analyze" | "execute" | "close" | "monthly";

export interface JobContext {
  today: string;
  force: boolean;
  trigger: "cron" | "manual";
  deadline: number; // epoch ms: cortar trabajo opcional antes del maxDuration
}

async function withLock<T>(job: JobName, key: string, ctx: JobContext, fn: () => Promise<T>) {
  const ins = await sql()<{ id: number }[]>`
    insert into job_runs (job, run_key, trigger) values (${job}, ${key}, ${ctx.trigger})
    on conflict (job, run_key) do update set status = 'running', started_at = now(), error = null, trigger = excluded.trigger
      where job_runs.status = 'failed' or (${job}='analyze' and job_runs.status='skipped') or (job_runs.status = 'running' and job_runs.started_at < now() - interval '15 minutes')
        or (${ctx.force} and job_runs.status <> 'running')
    returning id`;
  if (!ins[0]) return { skipped: `Ya ejecutado (${job} ${key})` };
  const id = ins[0].id;
  try {
    const details = await fn();
    const outcomes=job==="analyze"&&details&&typeof details==="object"?summarizeAgentOutcomes(details as Record<string,unknown>):null;
    const status=outcomes?.failed?"failed":outcomes?.pending?"skipped":outcomes?.terminal?"failed":details&&typeof details==="object"&&("skipped" in details||Object.values(details).some(v=>v&&typeof v==="object"&&"pending" in v))?"skipped":"succeeded";
    // Terminal polling is intentional, allowing an owner-queued retry to be resumed. It is not a fresh error.
    await sql()`update job_runs set status=${status},finished_at=now(),details=${sql().json((details??null) as never)},error=${outcomes?.failed?"analysis_failed":outcomes?.terminal?"terminal_workflow_failure_no_automatic_resubmit":null} where id=${id}`;
    return details;
  } catch (e) {
    await logError(`job.${job}`, e, { key });
    await sql()`update job_runs set status = 'failed', finished_at = now(), error = ${(e as Error).message.slice(0, 4000)} where id = ${id}`;
    throw e;
  }
}

async function sessionInfo(date: string) {
  const days = await calendarAround(date);
  const info = await tradingDayInfo(date);
  return { days, info, prev: previousTradingDay(days, date) };
}

export async function runJob(job: JobName, ctx: JobContext) {
  const { days, info, prev } = await sessionInfo(ctx.today);
  if (!info && !ctx.force) return { skipped: `${ctx.today} no es día hábil bursátil` };
  const cutoff = prev ?? addDays(ctx.today, -1);

  switch (job) {
    case "prepare":
      return withLock(job, ctx.today, ctx, async () => {
        await ensureExperiment();
        const universe = await refreshUniverse();
        const prices = await refreshPrices(cutoff);
        const coverage=await sql()< {n:number}[]>`select count(distinct symbol)::int as n from price_bars where date=${cutoff} and adjustment='all' and not is_mock`;
        if (flags.hasAlpaca() && coverage[0].n < universe.count) throw new Error("Cobertura insuficiente de precios para el análisis");
        const ids = flags.hasSec() ? await refreshIdentifiers() : { skipped: "sin SEC_USER_AGENT" };
        const macro = await refreshMacro(cutoff);
        // Prioridad de fundamentales y noticias: tenencias + candidatos.
        const exp = await getCurrentExperiment();
        const traders = exp ? (await getParticipants(exp.id)).filter((p) => p.kind !== "passive_benchmark") : [];
        const held: string[] = [];
        for (const t of traders) held.push(...[...replayLedger(await getLedger(t.id)).positions.values()].filter((p) => p.qty > 0).map((p) => p.symbol));
        const { rows } = await buildScreen(cutoff);
        const cands = selectCandidates(rows, 40, new Set(held)).map((r) => r.symbol);
        const fundamentals = await refreshFundamentals(cutoff, [...held, ...cands], 60, ctx.deadline - 60_000);
        const news = await refreshNews([...held, ...cands.slice(0, 25)], `${addDays(cutoff, -3)}T00:00:00Z`, new Date().toISOString());
        const ralliesResearch = await captureRalliesResearch(cands, ctx.today, ctx.deadline - 10_000);
        return { universe, prices, ids, macro, fundamentals, news, ralliesResearch };
      });

    case "analyze": {
      if(!ctx.force&&info&&nyMinutes()>parseHHMM(info.close)-60)return {skipped:"Fuera de ventana de análisis"};
      // Requiere datos del día: si `prepare` no terminó, no se bloquea el día (reintentable).
      const prep = await sql()<{ status: string }[]>`select status from job_runs where job = 'prepare' and run_key = ${ctx.today}`;
      if (!ctx.force && prep[0]?.status !== "succeeded") return { skipped: `prepare no finalizó hoy (${prep[0]?.status ?? "sin ejecutar"})` };
      return withLock(job, ctx.today, ctx, async () => {
        const exp = await getCurrentExperiment();
        if (!exp || exp.status !== "active" || !exp.start_date || ctx.today < exp.start_date) return { skipped: "Experimento no activo o antes de la fecha de inicio" };
        const r=await runAnalysis({ runType: "daily", tradingDate: ctx.today, cutoffDate: cutoff, isScheduledRebalance: false, deadline:ctx.deadline });
        if(summarizeAgentOutcomes(r).failed)console.error("[job.analyze] new analysis failure",{key:ctx.today,agents:Object.entries(r).filter(([,v])=>summarizeAgentOutcomes({v}).failed).map(([slug])=>slug)});
        return r;
      });
    }

    case "execute":
      return withLock(job, `${ctx.today}:${nyMinutes() < 12 * 60 ? "am" : "pm"}`, ctx, async () => {
        const close = info ? parseHHMM(info.close) : 16 * 60;
        if (!ctx.force && (nyMinutes() < 9 * 60 + 35 || nyMinutes() > close - 10)) return { skipped: "Fuera de la ventana de ejecución" };
        const exp = await getCurrentExperiment();
        const cfg = exp ? (await getConfig(exp.id)).config : null;
        if (!exp || exp.status !== "active" || !exp.start_date || ctx.today < exp.start_date) return { skipped: "Experimento no activo" };
        const result = await executePendingOrders(ctx.today);
        const synced = cfg ? await syncOpenOrders(cfg.simulated_commission_bps) : 0;
        if(Object.values(result).some(v=>v&&typeof v==="object"&&"error" in v))throw Error("Una o más cuentas paper no pudieron ejecutarse; revisar auditoría");
        return { result, synced };
      });

    case "close":
      return withLock(job, ctx.today, ctx, async () => {
        const close = info ? parseHHMM(info.close) : 16 * 60;
        if (!ctx.force && nyMinutes() < close + 20) return { skipped: "Aún no se cumplieron 20 min desde el cierre (datos SIP con 15 min de retraso)" };
        const exp = await getCurrentExperiment();
        const cfg = exp ? (await getConfig(exp.id)).config : null;
        if (!exp || exp.status !== "active" || !exp.start_date || ctx.today < exp.start_date) return { skipped: "Experimento no activo" };
        if (cfg) await syncOpenOrders(cfg.simulated_commission_bps);
        const prices = await refreshPrices(ctx.today);
        const dividends = await syncDividends(addDays(ctx.today, -10));
        const reconciliation = await reconcile();
        const valid = new Set(Object.entries(reconciliation.results??{}).filter(([,r])=>r&&typeof r==="object"&&"status" in r&&r.status==="ok").map(([slug])=>slug));
        const snapshots = await recordSnapshots(ctx.today,valid);
        if (reconciliation.status !== "ok" || Object.values(snapshots).some(s => s && typeof s === "object" && "skipped" in s)) throw new Error("Cierre incompleto: revisar valuación y conciliación");
        const ralliesBenchmark = Date.now() + 10_000 < ctx.deadline ? await captureRalliesBenchmark(ctx.today) : { skipped: "deadline" };
        return { prices, dividends, snapshots, reconciliation, ralliesBenchmark };
      });

    case "monthly":
      return withLock(job, monthOf(ctx.today), ctx, async () => {
        if (!ctx.force && !isFirstTradingDayOfMonth(days, ctx.today)) return { skipped: "No es el primer día hábil del mes" };
        const prevMonth = monthOf(addDays(`${monthOf(ctx.today)}-01`, -1));
        return generateMonthlyReport(prevMonth);
      });
  }
}

export function todayNY() {
  return nyDate();
}
