import "server-only";
import {sql} from "@/lib/db";
import {env,flags} from "@/lib/env";
import {getConfig,getLedger,getLatestUniverse,type Participant} from "@/lib/data/repo";
import {replayLedger,type LedgerEntry} from "@/lib/portfolio/ledger";
import {configForAgent,isInternalAgent} from "@/lib/experiment/agent-routing";
import {executionRisk,hasDelegation} from "@/lib/experiment/risk-policy";
import {executionBuyCheck,isFreshExecutionPrice} from "@/lib/risk/execution-check";
import {getLatestTrades} from "@/lib/integrations/alpaca/data";
import {nyDate,nyMinutes,parseHHMM} from "@/lib/calendar/time";
import {tradingDayInfo} from "@/lib/calendar/market";
type Order={id:string;symbol:string;side:"buy"|"sell";notional:number|null;qty:number|null;reference_price:number|null;finished_at:string;effective_risk:unknown;original_risk:unknown};
export async function reconcileInternal(p:Participant){
 const book=replayLedger(await getLedger(p.id));
 const [r]=await sql()<{n:number}[]>`select count(*)::int n from orders o where o.participant_id=${p.id} and o.broker='internal_paper' and o.status='filled' and not exists(select 1 from ledger_entries l where l.order_id=o.id and l.participant_id=o.participant_id)`;
 const status=book.cash>=-1e-6&&r.n===0?"ok":"mismatch";
 await sql()`insert into reconciliations(participant_id,status,diffs,broker_snapshot) values(${p.id},${status},${sql().json([])},${sql().json({broker:"internal_paper",cash:book.cash,positions:[...book.positions.values()],missing_ledger:r.n} as never)})`;
 return {status};
}
export async function executeInternal(p:Participant,date:string){
 if(flags.hardKillSwitch()||date!==nyDate())return {skipped:"paper safety guard"};
 const day=await tradingDayInfo(date);if(!day||nyMinutes()<parseHHMM(day.open)+5||nyMinutes()>parseHHMM(day.close)-10)return {skipped:"market window"};
 const {config}=await getConfig(p.experiment_id);
 if(config.kill_switch||!config.agent_enabled||config.execution_mode!=="paper"||!isInternalAgent(p,config))return {skipped:"paper disabled"};
 const local=configForAgent(p,config);
 if((await reconcileInternal(p)).status!=="ok")return {skipped:"ledger mismatch"};
 await sql()`update orders o set status='expired',error='No ejecutada en su sesión',updated_at=now() from decisions d where o.decision_id=d.id and o.participant_id=${p.id} and o.broker='internal_paper' and o.status='pending' and d.trading_date<${date}`;
 const orders=await sql()<Order[]>`select o.id,o.symbol,o.side,o.notional,o.qty,o.reference_price,ar.finished_at::text,ar.agent_config->'effective_risk' effective_risk,sv.config->'risk' original_risk from orders o join decisions d on d.id=o.decision_id join agent_runs ar on ar.id=d.run_id join settings_versions sv on sv.experiment_id=ar.experiment_id and sv.version=ar.settings_version join risk_evaluations re on re.id=o.risk_evaluation_id and re.approved where o.participant_id=${p.id} and o.broker='internal_paper' and o.status='pending' and o.origin='agent' and not o.is_mock and d.trading_date=${date} and ar.status='succeeded' and ar.output_valid and not ar.dry_run and not ar.is_mock order by case when o.side='sell' then 0 else 1 end,o.created_at`;
 if(!orders.length)return {submitted:0};
 const universe=await getLatestUniverse(),sectors=new Map((universe?.members??[]).map(m=>[m.symbol,m.sector]));
 const initial=replayLedger(await getLedger(p.id));const symbols=[...new Set([...orders.map(o=>o.symbol),...[...initial.positions.values()].filter(v=>v.qty>0).map(v=>v.symbol)])];
 const quotes=await getLatestTrades(symbols);let filled=0,deferred=0;
 for(const o of orders){
  const current=(await getConfig(p.experiment_id)).config;if(current.kill_switch||!current.agent_enabled||current.execution_mode!=="paper"||flags.hardKillSwitch())break;
  const now=Date.now(),q=quotes[o.symbol],fresh=(s:string)=>isFreshExecutionPrice(quotes[s]?.p,quotes[s]?.t,now);
  if(!fresh(o.symbol)||Date.parse(q.t)<Date.parse(o.finished_at)||nyDate(new Date(q.t))!==date){deferred++;continue;}
  const result=await sql().begin(async tx=>{
   await tx`select id from participants where id=${p.id} and broker='internal_paper' and active for update`;
   const [row]=await tx<{status:string}[]>`select status from orders where id=${o.id} and participant_id=${p.id} and broker='internal_paper' for update`;if(row?.status!=="pending")return false;
   const entries=await tx<LedgerEntry[]>`select entry_type,symbol,qty::float8,price::float8,amount::float8,occurred_at::text from ledger_entries where participant_id=${p.id} order by occurred_at,id`;
   const book=replayLedger(entries),price=q.p;
   const qty=Math.floor((o.notional!=null?Number(o.notional)/price:Number(o.qty))*1e8)/1e8;
   if(!Number.isFinite(qty)||qty<=0)return false;
   const amount=qty*price,fee=amount*local.simulated_commission_bps/10000;
   if(o.side==="sell"&&qty>(book.positions.get(o.symbol)?.qty??0)+1e-9)return false;
   if(o.side==="buy"){
    const positions=[...book.positions.values()].filter(v=>v.qty>0);if(positions.some(v=>!fresh(v.symbol)))return false;
    let limits;try{if(!o.effective_risk&&(!o.original_risk||hasDelegation(o.original_risk as typeof local.risk)))return false;limits=executionRisk(local.risk,o.effective_risk??o.original_risk);}catch{return false;}
    if(executionBuyCheck({holdings:positions.map(v=>({symbol:v.symbol,value:v.qty*quotes[v.symbol].p,sector:sectors.get(v.symbol)??"Unknown"})),symbol:o.symbol,sector:sectors.get(o.symbol)??"Unknown",cash:book.cash,amount,fee,limits}))return false;
   }
   const at=new Date().toISOString(),delta=o.side==="buy"?-(amount+fee):amount-fee;
   const raw={mode:"internal_paper",source:"Alpaca latest trade",feed:env().ALPACA_DATA_FEED_LATEST,quote:q,observed_at:at,assumption:"full simulated fill; not a broker execution"};
   await tx`update orders set status='filled',filled_qty=${qty},filled_avg_price=${price},commission=${fee},submitted_at=${at},filled_at=${at},raw=${tx.json(raw as never)},updated_at=now() where id=${o.id}`;
   await tx`insert into ledger_entries(participant_id,entry_type,symbol,qty,price,amount,occurred_at,trade_date,order_id,external_ref,note) values(${p.id},${o.side},${o.symbol},${o.side==="buy"?qty:-qty},${price},${delta},${at},${date},${o.id},${"internal-fill:"+o.id},'Simulación interna con cotización Alpaca')`;
   await tx`insert into order_events(order_id,status,payload) values(${o.id},'filled',${tx.json(raw as never)})`;return true;
  });
  if(result)filled++;else deferred++;
 }
 return {filled,deferred,mode:"internal_paper"};
}
