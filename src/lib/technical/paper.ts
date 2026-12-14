import "server-only";
import {sql} from "@/lib/db";
import {alpacaData} from "@/lib/integrations/alpaca/client";
import {tradingDays} from "@/lib/calendar/market";
import {nyDate,nyMinutes,parseHHMM} from "@/lib/calendar/time";
import {validBars,type Bar,type Frequency} from "./indicators";
import {directionalEnabled,DIRECTIONAL_VERSION,signedTarget,signedRebalance,PAPER_FEE,type PaperFill} from "./long-short";
type Book={strategy:string;frequency:Frequency|null;cash:string;shares:string;target:string|number;last_executed_decision_at:string|null;decided_at:string;last_signal_at:string|null;last_mark_at:string|null;started_at:string};
type Signal={id:string;frequency:Frequency;manual_retry:boolean;max_exposure:string;agent_id:string;bar_end:string;signal:string;ai_status:string;ai_decision:{action:string;max_exposure?:number}|null;indicators:{version?:string;structural:{price:number;sma200:number}}};
const feeRate=PAPER_FEE;
// Independent internal paper accounts; no broker orders. Only John and Aurora are bidirectional.
// Model decisions become actionable only when actually recorded; fills use the open
// of the first subsequently available regular-session 15-minute bar, not a prior price.
export async function syncTechnicalPaper(now=new Date()){
 const books=await sql()<Book[]>`select b.strategy,b.cash,b.shares,b.target,b.last_executed_decision_at::text,b.decided_at::text,b.last_signal_at::text,b.last_mark_at::text,b.started_at::text,a.frequency from public.technical_paper_books b left join public.technical_agents a on a.id=b.strategy`;
 if(!books.length)return {skipped:"no books"};
 const cutoff=new Date(now.getTime()-16*60000);
 const first=new Date(Math.min(...books.map(b=>Date.parse(b.last_mark_at??b.started_at))));
 if(cutoff<=first)return {skipped:"awaiting closed bars"};
 const days=await tradingDays(nyDate(first),nyDate(now));
 const sessions=new Map(days.map(d=>[d.date,d]));
 const raw:Bar[]=[];let token:string|undefined;
 for(let i=0;i<10;i++){
  const r=await alpacaData<{bars:Bar[]|null;next_page_token:string|null}>("/v2/stocks/SPY/bars",{timeframe:"15Min",start:first.toISOString(),end:cutoff.toISOString(),feed:"sip",adjustment:"raw",limit:10000,sort:"asc",page_token:token});
  raw.push(...(r.bars??[]));token=r.next_page_token??undefined;if(!token)break;if(i===9)throw Error("Paper history pagination incomplete");
 }
 const bars=validBars(raw).filter(b=>{const t=new Date(b.t),s=sessions.get(nyDate(t));if(!s)return false;const m=nyMinutes(t),o=parseHHMM(s.open),c=parseHHMM(s.close);return m>=o&&m+15<=c&&(m-o)%15===0&&t.getTime()+15*60000<=cutoff.getTime();});
 let fills=0;
 await sql().begin(async tx=>{
  const current=await tx<Book[]>`select b.strategy,b.cash,b.shares,b.target,b.last_executed_decision_at::text,b.decided_at::text,b.last_signal_at::text,b.last_mark_at::text,b.started_at::text,a.frequency from public.technical_paper_books b left join public.technical_agents a on a.id=b.strategy order by b.strategy for update of b`;
  for(const book of current){
   let cash=Number(book.cash),qty=Number(book.shares),last=book.last_mark_at,mark:number|null=null;
   const directional=directionalEnabled(book.strategy),intraday=directional&&book.frequency!==null&&book.frequency!=="daily";
   async function record(f:PaperFill,b:Bar,decisionAt:string,filledAt:string,execution:"next_open"|"session_close"|"overnight_recovery",nextQty:number){
    await tx`insert into public.technical_paper_fills(strategy,side,decision_at,filled_at,price,shares,fee,price_evidence) values(${book.strategy},${f.side},${decisionAt},${filledAt},${f.price},${f.shares},${f.fee},${tx.json({symbol:"SPY",feed:"sip",adjustment:"raw",timeframe:"15Min",bar:b,observed_at:now.toISOString(),fee_bps:10,execution,policy_version:DIRECTIONAL_VERSION,shares_before:qty,shares_after:nextQty} as never)})`;fills++;
   }
   async function flatten(b:Bar,filledAt:string,execution:"session_close"|"overnight_recovery",resetTarget:boolean){
    const result=signedRebalance(cash,qty,0,execution==="session_close"?b.c:b.o);
    if(result.fill)await record(result.fill,b,b.t,filledAt,execution,result.qty);
    cash=result.cash;qty=result.qty;
    if(resetTarget){book.target=0;book.decided_at=filledAt;book.last_executed_decision_at=filledAt;
     await tx`update public.technical_paper_books set target=0,decided_at=${filledAt},last_executed_decision_at=${filledAt} where strategy=${book.strategy}`;
    }
   }
   for(const b of bars){
    const open=Date.parse(b.t),end=new Date(open+15*60000).toISOString();
    if(open<Date.parse(book.started_at)||last&&Date.parse(end)<=Date.parse(last))continue;
    const sessionDate=nyDate(new Date(b.t)),session=sessions.get(sessionDate)!;
    // Do not carry an intraday target to a later session. Recover a missed close at the next observed open.
    if(intraday){
     const stale=Date.parse(book.decided_at)<open&&nyDate(new Date(book.decided_at))!==sessionDate;
     const missedClose=qty!==0&&!!last&&nyDate(new Date(last))!==sessionDate;
     if((stale&&(Number(book.target)!==0||qty!==0))||missedClose)await flatten(b,b.t,"overnight_recovery",stale);
    }
    if(open>=Date.parse(book.decided_at)&&book.last_executed_decision_at!==book.decided_at){
     if(directional){
      const result=signedRebalance(cash,qty,Number(book.target),b.o);
      if(result.fill)await record(result.fill,b,book.decided_at,b.t,"next_open",result.qty);
      cash=result.cash;qty=result.qty;
     }else{
     const target=Number(book.target),value=cash+qty*b.o;
     const desired=Math.floor((target*value/(b.o*(1+feeRate)))*1e8)/1e8;
     const delta=desired-qty;
     if(delta>1e-8&&cash>0){
      const q=Math.min(delta,Math.floor(cash/(b.o*(1+feeRate))*1e8)/1e8),fee=q*b.o*feeRate;
      if(q>0){await tx`insert into public.technical_paper_fills(strategy,side,decision_at,filled_at,price,shares,fee,price_evidence) values(${book.strategy},'buy',${book.decided_at},${b.t},${b.o},${q},${fee},${tx.json({symbol:'SPY',feed:'sip',adjustment:'raw',timeframe:'15Min',bar:b,observed_at:now.toISOString(),fee_bps:10} as never)})`;cash=Math.max(0,cash-q*b.o-fee);qty+=q;fills++;}
     }else if(delta< -1e-8){
      const q=Math.min(qty,-delta),fee=q*b.o*feeRate;await tx`insert into public.technical_paper_fills(strategy,side,decision_at,filled_at,price,shares,fee,price_evidence) values(${book.strategy},'sell',${book.decided_at},${b.t},${b.o},${q},${fee},${tx.json({symbol:'SPY',feed:'sip',adjustment:'raw',timeframe:'15Min',bar:b,observed_at:now.toISOString(),fee_bps:10} as never)})`;cash+=q*b.o-fee;qty=Math.max(0,qty-q);fills++;
     }
     }
     book.last_executed_decision_at=book.decided_at;
     await tx`update public.technical_paper_books set last_executed_decision_at=${book.decided_at} where strategy=${book.strategy}`;
    }
    // Scheduled close is known before the session; fill at the observed closing bar price.
    if(intraday&&nyMinutes(new Date(b.t))+15===parseHHMM(session.close)){
     const reset=Date.parse(book.decided_at)<=Date.parse(end);
     if(qty!==0||(reset&&Number(book.target)!==0))await flatten(b,end,"session_close",reset);
    }
    await tx`insert into public.technical_paper_marks(strategy,bar_end,value) values(${book.strategy},${end},${cash+qty*b.c}) on conflict do nothing`;
    last=end;mark=b.c;
   }
   if(mark!==null)await tx`update public.technical_paper_books set cash=${cash},shares=${qty},last_mark_at=${last},mark_price=${mark} where strategy=${book.strategy}`;
  }
 });
 const signals=await sql()<Signal[]>`select distinct on (r.agent_id) r.id,(r.indicators ? 'manual_retry') manual_retry,r.agent_id,a.max_exposure,r.frequency,r.bar_end::text,r.signal,r.ai_status,r.ai_decision,r.indicators from public.technical_runs r join public.technical_agents a on a.id=r.agent_id where a.monitoring_enabled and r.frequency=a.frequency and r.ai_status not in ('pending','busy','reserved') order by r.agent_id,r.bar_end desc,r.created_at desc`;
 for(const latest of signals){
  const directional=directionalEnabled(latest.agent_id),v2=latest.indicators.version===DIRECTIONAL_VERSION;
  const asOf=new Date(),today=nyDate(asOf),session=sessions.get(today);
  const intraday=directional&&latest.frequency!=="daily";
  const freshIntraday=!intraday||(!!session&&nyDate(new Date(latest.bar_end))===today&&nyMinutes(asOf)<parseHHMM(session.close));
  const ai=latest.ai_status==="completed"&&(!directional||v2)&&freshIntraday?latest.ai_decision?.action:null;
  const structure=latest.indicators.structural;
  await sql().begin(async tx=>{
   // A successful retry may replace the prior failed/no-op signal for this same candle exactly once.
   let applyRetry=false;
   if(latest.manual_retry&&latest.ai_status==="completed"){
    const [claimed]=await tx`update technical_runs set indicators=jsonb_set(indicators,'{manual_retry,applied}','true'::jsonb) where id=${latest.id} and ai_status='completed' and coalesce(indicators->'manual_retry'->>'applied','false')='false' returning id`;
    applyRetry=!!claimed;
   }
   const recorded=latest.ai_decision?.max_exposure;
   const configured=directional&&typeof recorded==="number"?Math.min(Number(latest.max_exposure),recorded):Number(latest.max_exposure);
   const target=signedTarget(latest.agent_id,latest.frequency,configured,ai??"hold");
   if(target!==null)await tx`update public.technical_paper_books set target=${target},decided_at=case when target<>${target} then now() else decided_at end,last_signal_at=${latest.bar_end} where strategy=${latest.agent_id} and (last_signal_at is null or last_signal_at<${latest.bar_end} or (${applyRetry} and last_signal_at=${latest.bar_end}))`;
   else await tx`update public.technical_paper_books set last_signal_at=${latest.bar_end} where strategy=${latest.agent_id} and (last_signal_at is null or last_signal_at<${latest.bar_end})`;
   if(latest.agent_id==="john"&&Number.isFinite(structure?.price)&&Number.isFinite(structure?.sma200)){
    const target=structure.price>structure.sma200?1:0;
    await tx`update public.technical_paper_books set target=${target},decided_at=case when target<>${target} then now() else decided_at end,last_signal_at=${latest.bar_end} where strategy='sma200' and (last_signal_at is null or last_signal_at<${latest.bar_end})`;
   }
  });
 }
 return {fills,bars:bars.length,mode:"internal_paper",feeBps:10};
}
