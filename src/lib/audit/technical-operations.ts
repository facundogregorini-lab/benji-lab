import "server-only";
import {sql} from "@/lib/db";
import {tradingDayInfo} from "@/lib/calendar/market";
import {nyDate,nyMinutes,parseHHMM} from "@/lib/calendar/time";

type LedgerAudit={strategy:string;started_at:string;last_mark_at:string|null;decided_at:string;last_signal_at:string|null;last_executed_decision_at:string|null;target:number;cash:number;shares:number;mark_price:number|null;fill_count:number;cash_ok:boolean;shares_ok:boolean;mark_ok:boolean|null;causal:boolean;price_matches:number;price_evidence_count:number;fee_ok:boolean;overdue_target:boolean};
type CycleCount={stage:string;agent_id:string|null;status:string;n:number};
export async function auditTechnicalOperations(date:string){
 const ledgers=await sql()<LedgerAudit[]>`select b.strategy,b.started_at::text,b.last_mark_at::text,b.decided_at::text,b.last_signal_at::text,b.last_executed_decision_at::text,b.target::float8,b.cash::float8,b.shares::float8,b.mark_price::float8,
 coalesce(f.n,0)::int fill_count,
 abs(b.cash-(b.initial_cash+coalesce(f.cash_delta,0)))<0.0001 cash_ok,
 abs(b.shares-coalesce(f.shares_delta,0))<0.000001 shares_ok,
 case when b.last_mark_at is null then null else m.value is not null and abs(m.value-(b.cash+b.shares*b.mark_price))<0.0001 end mark_ok,
 coalesce(f.causal,true) causal,coalesce(f.price_matches,0)::int price_matches,coalesce(f.price_evidence_count,0)::int price_evidence_count,coalesce(f.fee_ok,true) fee_ok,
 case when b.last_mark_at is null then false else b.last_executed_decision_at is distinct from b.decided_at and b.last_mark_at>=b.decided_at+interval '30 minutes' end overdue_target
 from technical_paper_books b left join lateral (select count(*) n,sum(case when side='buy' then -price*shares-fee else price*shares-fee end) cash_delta,sum(case when side='buy' then shares else -shares end) shares_delta,bool_and(filled_at>=decision_at and price>0 and shares>0) causal,count(*) filter(where price_evidence is not null) price_evidence_count,count(*) filter(where price_evidence->>'symbol'='SPY' and price_evidence->>'feed'='sip' and price_evidence->>'timeframe'='15Min' and case when price_evidence->>'execution'='session_close' then jsonb_typeof(price_evidence->'bar'->'c')='number' and (price_evidence->'bar'->>'c')::numeric=price and (price_evidence->'bar'->>'t')::timestamptz+interval '15 minutes'=filled_at else case when jsonb_typeof(price_evidence->'bar'->'o')='number' then (price_evidence->'bar'->>'o')::numeric=price else false end and case when jsonb_typeof(price_evidence->'bar'->'t')='string' then (price_evidence->'bar'->>'t')::timestamptz=filled_at else false end end) price_matches,bool_and(abs(fee-price*shares*0.001)<0.000001) fee_ok from technical_paper_fills where strategy=b.strategy) f on true left join technical_paper_marks m on m.strategy=b.strategy and m.bar_end=b.last_mark_at order by b.strategy`;
 const cycles=await sql()<CycleCount[]>`select stage,agent_id,status,count(*)::int n from technical_cycle_events where (occurred_at at time zone 'America/New_York')::date=${date}::date group by stage,agent_id,status`;
 const agents=await sql()<{id:string;frequency:string;monitoring_enabled:boolean;observed:number}[]>`select a.id,a.frequency,a.monitoring_enabled,(select count(*)::int from technical_runs r where r.agent_id=a.id and r.frequency=a.frequency and (r.bar_end at time zone 'America/New_York')::date=${date}::date) observed from technical_agents a`;
 const session=await tradingDayInfo(date);
 const now=new Date(),today=nyDate(now);
 // Delayed SIP needs 16 minutes; allow additional scheduler margin before grading.
 const readyMinutes=date<today?1440:date===today?nyMinutes(now)-25:-1;
 const coverage=agents.map(a=>{
  const b=ledgers.find(l=>l.strategy===a.id);
  let expected:number|null=null;
  if(session&&b&&a.monitoring_enabled&&nyDate(new Date(b.started_at))<=date){
   const open=parseHHMM(session.open),close=parseHHMM(session.close),start=nyDate(new Date(b.started_at))===date?nyMinutes(new Date(b.started_at)):open;
   if(a.frequency==="daily")expected=readyMinutes>=close&&start<close?1:0;
   else{const interval=a.frequency==="hourly"?60:15;expected=Math.max(0,Math.floor((Math.min(close,readyMinutes)-open)/interval)-Math.max(0,Math.floor((Math.max(open,start)-open)/interval)));}
  }
  return {...a,expected};
 });
 const marksDue=!!session&&readyMinutes>=parseHHMM(session.close);
 return {ledgers,cycles,coverage,marksDue,session:session?{open:session.open,close:session.close}:null,assumptions:{feeBps:10,execution:"next available regular-session 15-minute open; John v2 intraday closes at scheduled session close, missing close recovered at first observed next-session open; delayed SIP; no dividend, borrow fee or order-book liquidity model",priceValidation:"source bar consistency, not independent external verification",benchmarkDifference:"technical paper uses raw price returns and fixed simulated fee; fundamental uses Alpaca Paper; total-return benchmark differs",coverage:"approximate from current frequency and activation; intraday configuration changes require interpretation"}};
}
