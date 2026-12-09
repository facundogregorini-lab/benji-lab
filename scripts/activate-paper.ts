/** Explicit one-time formal paper launch. Never sends an order. Requires prior full dry-run. */
import { sql } from "@/lib/db";
import { env,flags } from "@/lib/env";
import { getAccount,getPositions,listOrders,getCalendar,getClock } from "@/lib/integrations/alpaca/trading";
import { verifyModel } from "@/lib/agent/runner";
import { getCurrentExperiment,getConfig,getParticipants } from "@/lib/data/repo";
import { startExperiment } from "@/lib/experiment/lifecycle";
import { addDays,nyDate } from "@/lib/calendar/time";
let step="config";
async function main(){
 const e=env();
 if(!flags.hardKillSwitch()||e.ALLOW_MOCKS!=="false"||!e.CRON_SECRET||e.CRON_SECRET.length<32||!flags.hasSec()||!flags.hasDatabase()||!flags.hasNeonAuth())throw Error("unsafe_config");
 const exp=await getCurrentExperiment();
 if(!exp||exp.status!=="draft"||exp.is_mock)throw Error("not_draft");
 step="preflight";
 const runs=await sql()`select 1 from agent_runs where experiment_id=${exp.id} and status='succeeded' and dry_run and not is_mock and output_valid is true`;
 const config=(await getConfig(exp.id)).config;
 if(!runs.length||config.model!=="gpt-6.2-astra"||config.budget.monthly_limit_usd!==30||!config.kill_switch||config.execution_mode!=="dry_run")throw Error("preflight_config");
 const [account,positions,orders,clock,model]=await Promise.all([getAccount(),getPositions(),listOrders({status:"open"}),getClock(),verifyModel(config.model)]);
 if(account.status!=="ACTIVE"||account.account_blocked||account.trading_blocked||Number(account.cash)<10000||positions.length||orders.length||!model.ok||clock.is_open)throw Error("preflight_broker");
 const today=nyDate();
 const days=await getCalendar(addDays(today,-14),addDays(today,14));
 const start=days.find(d=>d.date>today)?.date;
 if(!start)throw Error("no_next_session");
 const [counts]=await sql()< {bars:number;members:number;fundamentals:number;orders:number;ledger:number}[]>`select (select count(*)::int from price_bars where not is_mock) as bars,(select count(*)::int from universe_members) as members,(select count(*)::int from fundamentals) as fundamentals,(select count(*)::int from orders) as orders,(select count(*)::int from ledger_entries) as ledger`;
 if(counts.bars<140000||counts.members<490||counts.fundamentals<20||counts.orders||counts.ledger)throw Error("data_gate");
 const parts=await getParticipants(exp.id);
 if(parts.length!==2||!parts.some(p=>p.slug==="ai-main")||!parts.some(p=>p.kind==="passive_benchmark"))throw Error("participant_gate");
 step="start";
 const activated=await startExperiment(start,"system:owner-authorized-paper-launch");
 if(activated?.status!=="active"||activated.start_date!==start)throw Error("activation_failed");
 const cfg=(await getConfig(exp.id)).config;
 if(!cfg.kill_switch||cfg.execution_mode!=="paper")throw Error("activation_safety");
 console.log("BENJI_PAPER_START "+JSON.stringify({ok:true,start,capital_per_participant:10000,participants:parts.length,kill_switch:true,orders_sent:0}));
}
main().catch(e=>{console.log("BENJI_PAPER_START "+JSON.stringify({ok:false,step,reason:typeof e?.message==="string"&&/^[a-z_]+$/.test(e.message)?e.message:"validation_failed"}));process.exitCode=1;}).finally(async()=>{if(flags.hasDatabase())await sql().end();});
