/** Explicit owner-authorized first official analysis, for the next actual market session.
 * Never submits orders. Uses ordinary job locks and the same run type as the scheduled job.
 */
import {sql} from "@/lib/db";
import {env,flags} from "@/lib/env";
import {getCurrentExperiment,getConfig} from "@/lib/data/repo";
import {getClock,getAccount,getPositions,listOrders} from "@/lib/integrations/alpaca/trading";
import {nyDate,nyMinutes,parseHHMM} from "@/lib/calendar/time";
import {calendarAround} from "@/lib/calendar/market";
import {nextTradingDay,previousTradingDay} from "@/lib/calendar/schedule";
import {runJob} from "@/lib/jobs/routines";
let stage="config";
async function main(){
 if(process.env.VERCEL_ENV!=="production"||flags.hardKillSwitch()||env().ALLOW_MOCKS!=="false"||!flags.hasAlpaca()||!flags.hasOpenAI()||!flags.hasFred())throw Error("unsafe_environment");
 const exp=await getCurrentExperiment();
 if(!exp||exp.is_mock||exp.status!=="active"||!exp.start_date)throw Error("not_active");
 const {config}=await getConfig(exp.id);
 if(config.kill_switch||config.execution_mode!=="paper"||!config.agent_enabled)throw Error("not_enabled");
 const today=nyDate();
 const days=await calendarAround(today);
 const info=days.find(d=>d.date===today);
 const target=nextTradingDay(days,today);
 if(!target||target!==exp.start_date||!info||nyMinutes()<parseHHMM(info.close)+20)throw Error("not_first_completed_session");
 const cutoff=previousTradingDay(days,target);
 if(cutoff!==today)throw Error("invalid_cutoff");
 const [clock,account,pos,open]=await Promise.all([getClock(),getAccount(),getPositions(),listOrders({status:"open"})]);
 if(clock.is_open||account.status!=="ACTIVE"||account.account_blocked||account.trading_blocked||Number(account.cash)<exp.initial_capital||pos.length||open.length)throw Error("paper_preflight");
 const [before]=await sql()< {orders:number;ledger:number;snapshots:number}[]>`select (select count(*)::int from orders) as orders,(select count(*)::int from ledger_entries) as ledger,(select count(*)::int from portfolio_snapshots) as snapshots`;
 if(before.orders||before.snapshots||before.ledger!==2)throw Error("first_session_already_changed");
 const ctx={today:target,force:false,trigger:"manual" as const,deadline:Date.now()+650000};
 stage="prepare";
 await runJob("prepare",ctx);
 const [prep]=await sql()< {status:string}[]>`select status from job_runs where job='prepare' and run_key=${target}`;
 if(prep?.status!=="succeeded")throw Error("prepare_incomplete");
 console.log("BENJI_OFFICIAL_PREPARED "+JSON.stringify({target,cutoff}));
 stage="analysis";
 const result=await runJob("analyze",ctx);
 const [r]=await sql()< {status:string;dry_run:boolean;is_mock:boolean;output_valid:boolean;cost_usd:number}[]>`select status,dry_run,is_mock,output_valid,cost_usd from agent_runs where experiment_id=${exp.id} and trading_date=${target} and run_type='weekly' and not dry_run order by started_at desc limit 1`;
 if(!r||r.status!=="succeeded"||r.dry_run||r.is_mock||!r.output_valid)throw Error("official_analysis_not_valid");
 const [after]=await sql()< {orders:number;pending:number;ledger:number;snapshots:number}[]>`select (select count(*)::int from orders) as orders,(select count(*)::int from orders where status='pending' and broker='alpaca_paper' and broker_order_id is null) as pending,(select count(*)::int from ledger_entries) as ledger,(select count(*)::int from portfolio_snapshots) as snapshots`;
 if(after.orders!==after.pending||after.ledger!==before.ledger||after.snapshots!==before.snapshots)throw Error("unexpected_execution");
 console.log("BENJI_OFFICIAL_FIRST "+JSON.stringify({ok:true,target,cutoff,result,orders_pending:after.pending,orders_sent:0,cost:r.cost_usd}));
}
main().catch(e=>{console.log("BENJI_OFFICIAL_FIRST "+JSON.stringify({ok:false,stage,reason:typeof e?.message==="string"&&/^[a-z_]+$/.test(e.message)?e.message:"validation_failed"}));process.exitCode=1;}).finally(async()=>{await sql().end();});
