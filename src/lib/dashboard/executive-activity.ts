import "server-only";
import {sql} from "@/lib/db";
import {tradingDays} from "@/lib/calendar/market";
import {addDays,nyDate} from "@/lib/calendar/time";
import type {Bar,Features} from "@/lib/technical/indicators";
import type {DecisionDetail} from "@/components/decision-details";
export type TechnicalRunSummary={id:string;bar_end:string;created_at:string;frequency:string;signal:string;ai_status:string;model:string|null;cost_usd:number;ai_decision:{action:string;conviction:number;rationale:string;invalidation:string}|null;indicators:{recent?:Bar[];features?:Features;structural?:Features;feed?:string}};
export type FundamentalRunSummary={id:string;trading_date:string;started_at:string;status:string;model:string|null;cost_usd:number;market_summary:string|null;portfolio_assessment:string|null;cash_target_weight:number|null;no_trade:string|null;top_risks:string[]|null;tool_count:number;decisions:(DecisionDetail&{id:string;symbol:string;action:string;order_status:string|null})[]};
export async function loadExecutiveActivity(experimentId:string,technicalIds:string[]){
 const participants=await sql()<{id:string;slug:string;display_name:string;initial_capital:number;model:string|null;broker:string}[]>`select id,slug,display_name,initial_capital::float8,model,broker from participants where experiment_id=${experimentId} and kind='ai_agent' and active order by color_slot nulls last,created_at`;
 const now=new Date(), today=nyDate(now);
 const days=await tradingDays(today,addDays(today,14));
 const nextWindow=(minutes:number[])=>days.flatMap(d=>minutes.map(m=>new Date(d.date+"T00:00:00Z").getTime()+m*60000)).filter(ms=>ms>now.getTime()).sort((a,b)=>a-b)[0];
 const nextCheck=(minutes:number[])=>{const ms=nextWindow(minutes);return ms==null?null:new Date(ms).toISOString();};
 const fundamental=await Promise.all(participants.map(async p=>{
  const runs=await sql()<Omit<FundamentalRunSummary,"decisions">[]>`select id,trading_date::text,started_at::text,status,coalesce(model_resolved,model_requested) model,cost_usd::float8,output->>'market_summary' market_summary,output->>'portfolio_assessment' portfolio_assessment,(output->>'cash_target_weight')::float8 cash_target_weight,output->>'no_trade_rationale' no_trade,output->'top_risks' top_risks,jsonb_array_length(coalesce(tool_calls,'[]'::jsonb)) tool_count from agent_runs where participant_id=${p.id} and experiment_id=${experimentId} and not dry_run and not is_mock and status='succeeded' and output_valid order by started_at desc limit 3`;
  const recent=await Promise.all(runs.map(async r=>{
   const decisions=await sql()<FundamentalRunSummary["decisions"]>`select d.id,d.symbol,d.action,d.target_weight,d.thesis,d.conviction,d.uncertainty,d.horizon,d.intrinsic_value_low,d.intrinsic_value_high,d.valuation_method,d.risks,d.invalidation_conditions,d.sources,(select e.approved from risk_evaluations e where e.decision_id=d.id order by e.evaluated_at desc limit 1) approved,(select o.status from orders o where o.decision_id=d.id and not o.is_mock order by o.created_at desc limit 1) order_status from decisions d where d.run_id=${r.id} and not d.is_mock and not d.dry_run order by d.target_weight desc nulls last limit 20`;
   return {...r,decisions};
  }));
  const [activity]=await sql()<{n:number;filled:number;pending:number;cost:number}[]>`select (select count(*)::int from orders where participant_id=${p.id} and not is_mock and broker<>'dry_run') n,(select count(*)::int from orders where participant_id=${p.id} and not is_mock and status='filled') filled,(select count(*)::int from orders where participant_id=${p.id} and not is_mock and status in ('pending','submitted','accepted','partially_filled')) pending,(select coalesce(sum(cost_usd),0)::float8 from agent_runs where participant_id=${p.id} and not is_mock and not dry_run) cost`;
  const [snapshot]=await sql()<{cash:number;total_value:number;date:string}[]>`select cash::float8,total_value::float8,date::text from portfolio_snapshots where participant_id=${p.id} and not is_mock order by date desc limit 1`;
  const attempts=await sql()<{id:string;status:string;started_at:string;error:string|null;skip_reason:string|null;output_valid:boolean;filled:number;pending:number;orders:number}[]>`select r.id,r.status,r.started_at::text,r.error,r.skip_reason,r.output_valid,(select count(*)::int from orders o join decisions d on d.id=o.decision_id where d.run_id=r.id and not o.is_mock and o.status='filled') filled,(select count(*)::int from orders o join decisions d on d.id=o.decision_id where d.run_id=r.id and not o.is_mock and o.status in ('pending','submitted','accepted','partially_filled')) pending,(select count(*)::int from orders o join decisions d on d.id=o.decision_id where d.run_id=r.id and not o.is_mock) orders from agent_runs r where r.participant_id=${p.id} and r.experiment_id=${experimentId} and not r.is_mock and not r.dry_run order by r.started_at desc limit 10`;
  const failedStreak=attempts.findIndex(r=>r.status!=="failed");
  return {...p,recent,activity,snapshot:snapshot??null,latest:attempts[0]??null,failedStreak:failedStreak<0?attempts.length:failedStreak,nextCheck:nextCheck(p.broker==="internal_paper"?[835,895,1015]:[720])};
 }));
 const technical=await Promise.all(technicalIds.map(async id=>({id,runs:await sql()<TechnicalRunSummary[]>`select id,bar_end::text,created_at::text,frequency,signal,ai_status,model,cost_usd::float8,ai_decision,indicators from technical_runs where agent_id=${id} order by created_at desc limit 5`})));
 const [audit]=await sql()<{audit_date:string;status:string;cost_usd:number;summary:string|null}[]>`select audit_date::text,status,cost_usd::float8,assessment->>'summary' summary from benchy_audits order by audit_date desc limit 1`;
 return {fundamental,technical,audit:audit??null,technicalNextCheck:nextCheck(Array.from({length:40},(_,i)=>13*60+7+i*15))};
}
