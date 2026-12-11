import "server-only";
import {sql} from "@/lib/db";
import {alpacaData} from "@/lib/integrations/alpaca/client";
import {tradingDays} from "@/lib/calendar/market";
import {addDays,nyDate,nyMinutes,parseHHMM} from "@/lib/calendar/time";
import {validBars,type Bar} from "@/lib/technical/indicators";
import {replayPaired,type PairedEvent} from "./paired-replay";

/** Use recorded, prospective completion timestamps only. Both arms receive decisions at
 * identical times, and fill at subsequent regular-session opens. Not actual historical fills. */
export async function pairedTechnicalEvidence(date:string){
 const start=addDays(date,-29);
 const rows=await sql()< {id:string;agent_id:string;created_at:string;bar_end:string;reviewed_at:string;signal:PairedEvent["signal"];action:PairedEvent["action"];exposure:number;cost:number}[]>`
 select id::text,agent_id,created_at::text,bar_end::text,ai_decision->>'reviewed_at' reviewed_at,signal,ai_decision->>'action' action,(ai_decision->>'max_exposure')::float8 exposure,cost_usd::float8 cost
 from technical_runs where ai_status='completed' and ai_decision->>'audit_protocol'='paired-v1' and (created_at at time zone 'America/New_York')::date between ${start} and ${date}
 order by created_at,id`;
 const eligible=rows.filter(r=>Number.isFinite(Date.parse(r.reviewed_at))&&Date.parse(r.reviewed_at)>=Date.parse(r.created_at)&&Date.parse(r.reviewed_at)>=Date.parse(r.bar_end)&&nyDate(new Date(r.reviewed_at))<=date&&["buy","sell","hold"].includes(r.signal)&&["hold",r.signal].includes(r.action)&&Number.isFinite(r.exposure)&&r.exposure>=0&&r.exposure<=1);
 const basis={start,end:date,protocol:"paired-v1",feeBps:10,initialUsd:10000,limitations:"Rolling 30 calendar days; prospectively timestamped paired decisions only, raw SPY, zero cash yield and dividends, same availability and fees, no actual fills or significance. Excludes unpaired failures and their cost."};
 if(!eligible.length)return {...basis,rows:[],status:"waiting_for_prospective_pairs"};
 try{
  const sessions=await tradingDays(start,date),byDate=new Map(sessions.map(s=>[s.date,s]));
  const raw=await alpacaData<{bars:Bar[]|null;next_page_token:string|null}>("/v2/stocks/SPY/bars",{timeframe:"15Min",start:start+"T00:00:00Z",end:addDays(date,1)+"T00:00:00Z",feed:"sip",adjustment:"raw",limit:10000,sort:"asc"});
  if(raw.next_page_token)return {...basis,rows:[],status:"incomplete_price_history"};
  const bars=validBars(raw.bars??[]).filter(b=>{const t=new Date(b.t),s=byDate.get(nyDate(t));if(!s)return false;const m=nyMinutes(t),o=parseHHMM(s.open),c=parseHHMM(s.close);return m>=o&&m+15<=c&&(m-o)%15===0&&Date.parse(b.t)+31*60000<=Date.now();});
  const counts=new Map<string,number>();for(const b of bars){const d=nyDate(new Date(b.t));counts.set(d,(counts.get(d)??0)+1);}
  const complete=sessions.every(s=>counts.get(s.date)===(parseHHMM(s.close)-parseHHMM(s.open))/15);
  if(!complete)return {...basis,rows:[],status:"incomplete_price_history"};
  return {...basis,status:"descriptive",rows:[...new Set(eligible.map(r=>r.agent_id))].map(id=>({id,...replayPaired(eligible.filter(r=>r.agent_id===id).map(r=>({at:r.reviewed_at,signal:r.signal,action:r.action,exposure:r.exposure,cost:r.cost})),bars)}))};
 }catch{return {...basis,rows:[],status:"price_verification_unavailable"};}
}
