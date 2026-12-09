/** One-off, real-data rehearsal of the next session. No orders, no snapshots, no ledger changes. */
import { sql } from "@/lib/db";
import { flags,env } from "@/lib/env";
import { getCurrentExperiment,getConfig } from "@/lib/data/repo";
import { getClock,getCalendar,listOrders,getPositions } from "@/lib/integrations/alpaca/trading";
import { addDays,nyDate,nyMinutes,parseHHMM } from "@/lib/calendar/time";
import { refreshPrices,refreshUniverse } from "@/lib/intelligence/refresh";
import { runAnalysis } from "@/lib/experiment/analysis";
async function main(){
 const exp=await getCurrentExperiment();
 if(!exp||exp.is_mock||!flags.hardKillSwitch()||env().ALLOW_MOCKS!=="false")throw Error("unsafe rehearsal environment");
 const clock=await getClock();
 if(clock.is_open)throw Error("rehearsal is limited to outside market hours");
 const today=nyDate();
 const days=await getCalendar(addDays(today,-10),addDays(today,10));
 const completed=days.filter(d=>d.date<today||(d.date===today&&nyMinutes()>parseHHMM(d.close)+20)).at(-1);
 if(!completed)throw Error("No completed trading session");
 const cutoff=completed.date;
 const tradingDate=days.find(d=>d.date>cutoff)?.date;
 if(!tradingDate)throw Error("No next trading session");
 const before=await sql()< {orders:number;ledger:number;snapshots:number}[]>`select (select count(*)::int from orders) as orders,(select count(*)::int from ledger_entries) as ledger,(select count(*)::int from portfolio_snapshots) as snapshots`;
 const existing=await sql()`select 1 from agent_runs where experiment_id=${exp.id} and run_type='manual' and trading_date=${tradingDate}`;
 if(existing.length)throw Error("A rehearsal for the next session already exists");
 const u=await refreshUniverse();
 if(u.asOf>cutoff)throw Error("Holdings newer than cutoff");
 await refreshPrices(cutoff);
 const cov=await sql()< {n:number}[]>`select count(distinct symbol)::int as n from price_bars where date=${cutoff} and adjustment='all' and not is_mock`;
 if(cov[0].n<u.count)throw Error("Incomplete latest session");
 const {config}=await getConfig(exp.id);
 const [positions,open]=await Promise.all([getPositions(),listOrders({status:"open"})]);
 console.log("BENJI_REHEARSAL_DATA "+JSON.stringify({cutoff,tradingDate,coverage:cov[0].n,paper_positions:positions.length,open_orders:open.length,monthly_budget:config.budget.monthly_limit_usd}));
 const result=await runAnalysis({runType:"manual",tradingDate,cutoffDate:cutoff,isScheduledRebalance:true,forceDryRun:true,actor:"system:owner-requested-rehearsal"});
 const after=await sql()< {orders:number;ledger:number;snapshots:number}[]>`select (select count(*)::int from orders) as orders,(select count(*)::int from ledger_entries) as ledger,(select count(*)::int from portfolio_snapshots) as snapshots`;
 if(JSON.stringify(before)!==JSON.stringify(after))throw Error("Unexpected state change");
 const r=result["ai-main"] as {ok?:boolean;dryRun?:boolean;isMock?:boolean}|undefined;
 if(!r?.ok||!r.dryRun||r.isMock)throw Error("Rehearsal unsuccessful");
 console.log("BENJI_REHEARSAL "+JSON.stringify({ok:true,cutoff,tradingDate,result,orders_sent:0}));
}
main().catch(e=>{console.log("BENJI_REHEARSAL "+JSON.stringify({ok:false,reason:typeof e?.message==="string"&&/^[A-Za-z0-9 ._-]{1,100}$/.test(e.message)?e.message:"source_or_validation_error",status:typeof e?.status==="number"?e.status:null,orders_sent:0}));process.exitCode=1;}).finally(async()=>{await sql().end();});
