import "server-only";
import { sql } from "@/lib/db";
import { getConfig,getCurrentExperiment } from "@/lib/data/repo";
import { flags,env } from "@/lib/env";
import { monthOf,nyDate } from "@/lib/calendar/time";
import { aiCostForMonth } from "@/lib/data/repo";

export async function loadLabStatus(){
 const exp=await getCurrentExperiment();
 if(!exp)return null;
 const {config}=await getConfig(exp.id);
 const [counts]=await sql()< {members:number;bars:number;fundamentals:number;news:number;orders:number}[]>`select (select member_count from universe_snapshots where not is_mock order by as_of desc,id desc limit 1) as members,(select count(*)::int from price_bars where not is_mock) as bars,(select count(distinct symbol)::int from fundamentals) as fundamentals,(select count(*)::int from news_items) as news,(select count(*)::int from orders where experiment_id=${exp.id} and not is_mock and broker<>'dry_run') as orders`;
 const [run]=await sql()< {id:string;status:string;dry_run:boolean;trading_date:string;cost_usd:number;market_summary:string|null;rationale:string|null;tool_count:number;started_at:string}[]>`select id,status,dry_run,trading_date,cost_usd,output->>'market_summary' as market_summary,output->>'no_trade_rationale' as rationale,jsonb_array_length(coalesce(tool_calls,'[]'::jsonb)) as tool_count,started_at::text from agent_runs where experiment_id=${exp.id} and not is_mock and status='succeeded' and output_valid order by started_at desc limit 1`;
 const decisions=run?await sql()< {id:string;symbol:string;action:string;target_weight:number;thesis:string;conviction:string;uncertainty:string;approved:boolean|null}[]>`select d.id,d.symbol,d.action,d.target_weight,d.thesis,d.conviction,d.uncertainty,r.approved from decisions d left join risk_evaluations r on r.decision_id=d.id where d.run_id=${run.id} order by d.target_weight desc nulls last limit 15`:[];
 const jobs=await sql()< {job:string;status:string;started_at:string;finished_at:string|null}[]>`select distinct on(job) job,status,started_at::text,finished_at::text from job_runs order by job,started_at desc`;
 const [errors]=await sql()< {count:number}[]>`select count(*)::int as count from error_logs where at>now()-interval '24 hours'`;
 const spent=await aiCostForMonth(monthOf(nyDate()));
 return {experiment:exp,config,counts,run,decisions,jobs,errors:errors.count,spent,killed:flags.hardKillSwitch()||config.kill_switch,sources:{openai:flags.hasOpenAI(),alpaca:flags.hasAlpaca(),sec:flags.hasSec(),fred:flags.hasFred(),rallies:!!env().RALLIES_API_KEY&&env().RALLIES_RESEARCH_ENABLED==="true"}};
}
