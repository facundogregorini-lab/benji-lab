import "server-only";
import {sql} from "@/lib/db";
import {alpacaData} from "@/lib/integrations/alpaca/client";
import {tradingDays} from "@/lib/calendar/market";
import {nyDate,nyMinutes,parseHHMM,addDays} from "@/lib/calendar/time";
import {validBars,type Bar} from "./indicators";
type Book={strategy:string;cash:string;shares:string;target:string|number;last_executed_decision_at:string|null;decided_at:string;last_signal_at:string|null;last_mark_at:string|null;started_at:string};
type Signal={id:string;manual_retry:boolean;max_exposure:string;agent_id:string;bar_end:string;signal:string;ai_status:string;ai_decision:{action:string}|null;indicators:{structural:{price:number;sma200:number}}};
const feeRate=.001;
// Independent internal paper accounts; no broker order calls, no leverage, no shorts.
// Model decisions become actionable only when actually recorded; fills use the open
// of the first subsequently available regular-session 15-minute bar, not a prior price.
export async function syncTechnicalPaper(now=new Date()){
 const books=await sql()<Book[]>`select strategy,cash,shares,target,last_executed_decision_at::text,decided_at::text,last_signal_at::text,last_mark_at::text,started_at::text from public.technical_paper_books`;
 if(!books.length)return {skipped:"no books"};
 const cutoff=new Date(now.getTime()-16*60000);
 const first=new Date(Math.min(...books.map(b=>Date.parse(b.last_mark_at??b.started_at))));
 if(cutoff<=first)return {skipped:"awaiting closed bars"};
 const days=await tradingDays(nyDate(first),nyDate(cutoff));
 const sessions=new Map(days.map(d=>[d.date,d]));
 const raw:Bar[]=[];let token:string|undefined;
 for(let i=0;i<10;i++){
  const r=await alpacaData<{bars:Bar[]|null;next_page_token:string|null}>("/v2/stocks/SPY/bars",{timeframe:"15Min",start:first.toISOString(),end:cutoff.toISOString(),feed:"sip",adjustment:"raw",limit:10000,sort:"asc",page_token:token});
  raw.push(...(r.bars??[]));token=r.next_page_token??undefined;if(!token)break;if(i===9)throw Error("Paper history pagination incomplete");
 }
 const bars=validBars(raw).filter(b=>{const t=new Date(b.t),s=sessions.get(nyDate(t));if(!s)return false;const m=nyMinutes(t),o=parseHHMM(s.open),c=parseHHMM(s.close);return m>=o&&m+15<=c&&(m-o)%15===0&&t.getTime()+15*60000<=cutoff.getTime();});
 let fills=0;
 await sql().begin(async tx=>{
  const current=await tx<Book[]>`select strategy,cash,shares,target,last_executed_decision_at::text,decided_at::text,last_signal_at::text,last_mark_at::text,started_at::text from public.technical_paper_books order by strategy for update`;
  for(const book of current){
   let cash=Number(book.cash),qty=Number(book.shares),last=book.last_mark_at,mark:number|null=null;
   for(const b of bars){
    const open=Date.parse(b.t),end=new Date(open+15*60000).toISOString();
    if(open<Date.parse(book.started_at)||last&&Date.parse(end)<=Date.parse(last))continue;
    if(open>=Date.parse(book.decided_at)&&book.last_executed_decision_at!==book.decided_at){
     const target=Number(book.target),value=cash+qty*b.o;
     const desired=Math.floor((target*value/(b.o*(1+feeRate)))*1e8)/1e8;
     const delta=desired-qty;
     if(delta>1e-8&&cash>0){
      const q=Math.min(delta,Math.floor(cash/(b.o*(1+feeRate))*1e8)/1e8),fee=q*b.o*feeRate;
      if(q>0){await tx`insert into public.technical_paper_fills(strategy,side,decision_at,filled_at,price,shares,fee,price_evidence) values(${book.strategy},'buy',${book.decided_at},${b.t},${b.o},${q},${fee},${tx.json({symbol:'SPY',feed:'sip',adjustment:'raw',timeframe:'15Min',bar:b,observed_at:now.toISOString(),fee_bps:10} as never)})`;cash=Math.max(0,cash-q*b.o-fee);qty+=q;fills++;}
     }else if(delta< -1e-8){
      const q=Math.min(qty,-delta),fee=q*b.o*feeRate;await tx`insert into public.technical_paper_fills(strategy,side,decision_at,filled_at,price,shares,fee,price_evidence) values(${book.strategy},'sell',${book.decided_at},${b.t},${b.o},${q},${fee},${tx.json({symbol:'SPY',feed:'sip',adjustment:'raw',timeframe:'15Min',bar:b,observed_at:now.toISOString(),fee_bps:10} as never)})`;cash+=q*b.o-fee;qty=Math.max(0,qty-q);fills++;
     }
     book.last_executed_decision_at=book.decided_at;
     await tx`update public.technical_paper_books set last_executed_decision_at=${book.decided_at} where strategy=${book.strategy}`;
    }
    await tx`insert into public.technical_paper_marks(strategy,bar_end,value) values(${book.strategy},${end},${cash+qty*b.c}) on conflict do nothing`;
    last=end;mark=b.c;
   }
   if(mark!==null)await tx`update public.technical_paper_books set cash=${cash},shares=${qty},last_mark_at=${last},mark_price=${mark} where strategy=${book.strategy}`;
  }
 });
 const signals=await sql()<Signal[]>`select distinct on (r.agent_id) r.id,(r.indicators ? 'manual_retry') manual_retry,r.agent_id,a.max_exposure,r.bar_end::text,r.signal,r.ai_status,r.ai_decision,r.indicators from public.technical_runs r join public.technical_agents a on a.id=r.agent_id where a.monitoring_enabled and r.frequency=a.frequency and r.ai_status not in ('pending','busy','reserved') order by r.agent_id,r.bar_end desc,r.created_at desc`;
 for(const latest of signals){
  const ai=latest.ai_status==="completed"?latest.ai_decision?.action:null;
  const structure=latest.indicators.structural;
  await sql().begin(async tx=>{
   // A successful retry may replace the prior failed/no-op signal for this same candle exactly once.
   let applyRetry=false;
   if(latest.manual_retry&&latest.ai_status==="completed"){
    const [claimed]=await tx`update technical_runs set indicators=jsonb_set(indicators,'{manual_retry,applied}','true'::jsonb) where id=${latest.id} and ai_status='completed' and coalesce(indicators->'manual_retry'->>'applied','false')='false' returning id`;
    applyRetry=!!claimed;
   }
   const target=ai==="buy"?Number(latest.max_exposure):0;
   if(ai==="buy"||ai==="sell")await tx`update public.technical_paper_books set target=${target},decided_at=case when target<>${target} then now() else decided_at end,last_signal_at=${latest.bar_end} where strategy=${latest.agent_id} and (last_signal_at is null or last_signal_at<${latest.bar_end} or (${applyRetry} and last_signal_at=${latest.bar_end}))`;
   else await tx`update public.technical_paper_books set last_signal_at=${latest.bar_end} where strategy=${latest.agent_id} and (last_signal_at is null or last_signal_at<${latest.bar_end})`;
   if(latest.agent_id==="john"&&Number.isFinite(structure?.price)&&Number.isFinite(structure?.sma200)){
    const target=structure.price>structure.sma200?1:0;
    await tx`update public.technical_paper_books set target=${target},decided_at=case when target<>${target} then now() else decided_at end,last_signal_at=${latest.bar_end} where strategy='sma200' and (last_signal_at is null or last_signal_at<${latest.bar_end})`;
   }
  });
 }
 return {fills,bars:bars.length,mode:"internal_paper",feeBps:10};
}
