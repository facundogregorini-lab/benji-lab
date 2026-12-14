import "server-only";
import { sql } from "@/lib/db";
import { getConfig,getCurrentExperiment } from "@/lib/data/repo";
import { flags,env } from "@/lib/env";
import { monthOf,nyDate } from "@/lib/calendar/time";
import { aiCostForMonth } from "@/lib/data/repo";
import { tradingDayInfo } from "@/lib/calendar/market";
import type { DecisionDetail } from "@/components/decision-details";
import { operationalAlerts } from "./operational-health";

export async function loadLabStatus(options:{includeAnalysis?:boolean}={}){
 const exp=await getCurrentExperiment();
 if(!exp)return null;
 const {config}=await getConfig(exp.id);
 const [counts]=await sql()< {members:number;bars:number;fundamentals:number;news:number;orders:number}[]>`select (select member_count from universe_snapshots where not is_mock order by as_of desc,id desc limit 1) as members,(select count(*)::int from price_bars where not is_mock) as bars,(select count(distinct symbol)::int from fundamentals) as fundamentals,(select count(*)::int from news_items) as news,(select count(*)::int from orders where experiment_id=${exp.id} and not is_mock and broker<>'dry_run') as orders`;
 const [run]=options.includeAnalysis===false?[]:await sql()< {id:string;status:string;dry_run:boolean;trading_date:string;cost_usd:number;market_summary:string|null;portfolio_assessment:string|null;risk_policy:{max_position_weight:number;max_sector_weight:number;max_positions:number;rationale:string}|null;cash_target_weight:number|null;top_risks:string[]|null;rationale:string|null;tool_count:number;started_at:string}[]>`select id,status,dry_run,trading_date,cost_usd,output->>'market_summary' as market_summary,output->>'portfolio_assessment' as portfolio_assessment,output->'risk_policy' as risk_policy,(output->>'cash_target_weight')::numeric as cash_target_weight,output->'top_risks' as top_risks,output->>'no_trade_rationale' as rationale,jsonb_array_length(coalesce(tool_calls,'[]'::jsonb)) as tool_count,started_at::text from agent_runs where experiment_id=${exp.id} and not is_mock and status='succeeded' and output_valid order by dry_run asc,started_at desc limit 1`;
 const decisions=run?await sql()< (DecisionDetail & {id:string;symbol:string;action:string;target_weight:number;thesis:string;approved:boolean|null})[]>`select d.id,d.symbol,d.action,d.target_weight,d.thesis,d.conviction,d.uncertainty,d.horizon,d.intrinsic_value_low,d.intrinsic_value_high,d.valuation_method,d.risks,d.invalidation_conditions,d.sources,r.approved,(select x->>'opportunity_cost' from jsonb_array_elements(ar.output->'decisions') x where x->>'symbol'=d.symbol limit 1) as opportunity_cost from decisions d join agent_runs ar on ar.id=d.run_id left join risk_evaluations r on r.decision_id=d.id where d.run_id=${run.id} order by d.target_weight desc nulls last limit 15`:[];
 const jobs=await sql()< {job:string;status:string;started_at:string;finished_at:string|null;run_key:string}[]>`select distinct on(job) job,status,started_at::text,finished_at::text,run_key from job_runs order by job,started_at desc`;
 const [errors]=await sql()< {count:number}[]>`select count(*)::int as count from error_logs where at>now()-interval '24 hours'`;
 const spent=await aiCostForMonth(monthOf(nyDate()));
 const today=nyDate();
 const now=new Date();
 const [reconciliation]=await sql()< {status:string;at:string}[]>`select r.status,r.at::text as at from reconciliations r join participants p on p.id=r.participant_id where p.experiment_id=${exp.id} order by r.at desc limit 1`;
 const [unresolved]=await sql()< {n:number}[]>`select count(*)::int as n from orders where experiment_id=${exp.id} and status in ('submitted','accepted','partially_filled') and not is_mock`;
 const killed=flags.hardKillSwitch()||config.kill_switch;
 const alerts=operationalAlerts({nowMs:now.getTime(),date:today,startDate:exp.start_date,active:exp.status==="active",paused:killed,spent,budget:config.budget.monthly_limit_usd,errors:errors.count,jobs,isTradingDay:!!(await tradingDayInfo(today)),utcMinute:now.getUTCHours()*60+now.getUTCMinutes(),reconciliation:reconciliation?.status??null,unresolved:unresolved.n});
 const failures=await sql()<{id:string;display_name:string;n:number}[]>`select p.id,p.display_name,count(*)::int n from participants p join agent_runs r on r.participant_id=p.id and r.experiment_id=p.experiment_id where p.experiment_id=${exp.id} and p.active and p.kind='ai_agent' and not r.is_mock and not r.dry_run and r.status='failed' and r.started_at>now()-interval '24 hours' and not exists(select 1 from agent_runs ok where ok.participant_id=p.id and ok.experiment_id=p.experiment_id and not ok.is_mock and not ok.dry_run and ok.status='succeeded' and ok.output_valid and ok.started_at>r.started_at) group by p.id,p.display_name having count(*)>=2`;
 for(const f of failures)alerts.push({severity:"critical",code:"agent-failure-"+f.id,message:`${f.display_name}: ${f.n} fallos en las últimas 24 h sin análisis válido posterior. Revisar Benji Auditor.`});
 return {experiment:exp,config,counts,run,decisions,jobs,alerts,reconciliation,unresolved:unresolved.n,errors:errors.count,spent,killed,sources:{openai:flags.hasOpenAI(),alpaca:flags.hasAlpaca(),sec:flags.hasSec(),fred:flags.hasFred(),rallies:!!env().RALLIES_API_KEY&&env().RALLIES_RESEARCH_ENABLED==="true"}};
}
