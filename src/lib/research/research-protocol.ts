import {createHash} from "node:crypto";
import {canonicalSpec,runStrategyExperiment,type ResearchBar,type StrategySpec} from "./strategy-experiment";
import {holm,outperformanceTest} from "../metrics/significance";
export const PROTOCOL="benji-research-v1";
export const digest=(x:unknown)=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
type Window={start:string;end:string};
export type Dataset={symbol:string;source:string;adjustment:"all";bars:ResearchBar[];expectedSessions:string[];sha256:string};
export type Plan={development:Window;validation:Window;observed:Window;costBps:number;stressBps:number;maxCandidates:number};
export type Hypothesis={strategy:StrategySpec;reason:string};
export type Result=ReturnType<typeof runStrategyExperiment>;
export function validateDataset(d:Dataset){
 if(d.adjustment!=="all"||!d.symbol||!d.source||!d.bars.length||d.bars.length>100000||d.bars.length!==d.expectedSessions.length)throw Error("Incomplete data or manifest");
 for(let i=0;i<d.bars.length;i++){const b=d.bars[i];if(b.date!==d.expectedSessions[i]||!/^\d{4}-\d{2}-\d{2}$/.test(b.date)||!Number.isFinite(Date.parse(b.date))||new Date(b.date).toISOString().slice(0,10)!==b.date||!Number.isFinite(b.open)||!Number.isFinite(b.close)||b.open<=0||b.close<=0||(i>0&&b.date<=d.bars[i-1].date))throw Error("Data/calendar mismatch");}
 if(digest(d.bars.map(b=>({date:b.date,open:b.open,close:b.close})))!==d.sha256)throw Error("Data digest mismatch");
}
export function validatePlan(p:Plan,d:Dataset){
 validateDataset(d);
 const windows=[p.development,p.validation,p.observed];
 if(!Number.isInteger(p.maxCandidates)||p.maxCandidates<1||p.maxCandidates>100||!Number.isInteger(p.costBps)||p.costBps<0||!Number.isInteger(p.stressBps)||p.stressBps<=p.costBps||p.stressBps>100)throw Error("Invalid budget or costs");
 windows.forEach((w,i)=>{if(!d.expectedSessions.includes(w.start)||!d.expectedSessions.includes(w.end)||w.start>w.end||(i>0&&windows[i-1].end>=w.start)||d.expectedSessions.filter(x=>x>=w.start&&x<=w.end).length<60)throw Error("Invalid nonoverlapping windows");});
}
export function hypothesisId(s:StrategySpec){return digest(canonicalSpec({strategy:s,start:"2020-01-01",end:"2020-12-31",costBps:0}).strategy);}
export function proposalCatalog():Hypothesis[]{
 const h:Hypothesis[]=[];
 for(const lookback of [10,20,50,100,200]){
  h.push({strategy:{kind:"trend",lookback},reason:"Test persistence above a trailing average"});
  h.push({strategy:{kind:"momentum",lookback},reason:"Test directional persistence"});
  for(const entryPct of [1,3,5]){
   h.push({strategy:{kind:"mean_reversion",lookback,entryPct},reason:"Test reversal after deviation from average"});
   h.push({strategy:{kind:"regime",lookback,entryPct},reason:"Test switching between trend and reversal using lagged return"});
  }
 }
 return h;
}
// All historical windows are observed/exploratory, even when partitioned.
export function planNext(previous:readonly string[],limit:number,proposals:readonly Hypothesis[]=proposalCatalog()){
 if(!Number.isInteger(limit)||limit<1||limit>100||proposals.length>500)throw Error("Invalid candidate budget");
 const known=new Set(previous),out:Hypothesis[]=[];
 for(const h of proposals){if(typeof h.reason!=="string"||h.reason.trim().length<10||h.reason.length>700||h.strategy.kind==="buy_hold")throw Error("Invalid research proposal");const id=hypothesisId(h.strategy);if(known.has(id))continue;known.add(id);out.push({strategy:h.strategy,reason:h.reason});if(out.length===limit)break;}
 return out;
}
const compact=(r:Result)=>({experimentId:r.experimentId,returnPct:r.returnPct,drawdownPct:r.drawdownPct,sharpe:r.sharpe,exposurePct:r.exposurePct,transactions:r.transactions,feesUsd:r.feesUsd,sessions:r.sessions});
function paired(a:Result,b:Result){if(a.firstDate!==b.firstDate||a.lastDate!==b.lastDate||a.sessions!==b.sessions)throw Error("Unaligned samples");return a.returns.map((r,i)=>r-b.returns[i]);}
export function runResearch(d:Dataset,p:Plan,previous:readonly string[]=[],proposals?:readonly Hypothesis[]){
 validatePlan(p,d);
 const hypotheses=planNext(previous,p.maxCandidates,proposals);
 const windows=[p.development,p.validation,p.observed];
 const run=(strategy:StrategySpec,w:Window,costBps=p.costBps)=>runStrategyExperiment(d.bars,{strategy,...w,costBps});
 const controls=windows.map(w=>run({kind:"buy_hold"},w));
 const baselineStress=run({kind:"buy_hold"},p.validation,p.stressBps);
 const rows=hypotheses.map(h=>{
  const id=hypothesisId(h.strategy);
  try{
   const development=run(h.strategy,p.development),validation=run(h.strategy,p.validation),stress=run(h.strategy,p.validation,p.stressBps);
   const test=outperformanceTest(paired(validation,controls[1]));
   // No selection on observed window. Compute it for diagnostics only, after freezing selection below.
   return {id,h,status:"completed" as const,development:compact(development),validation:compact(validation),stress:compact(stress),p:test.pValue,excess:validation.returnPct-controls[1].returnPct,stressExcess:stress.returnPct-baselineStress.returnPct};
  }catch(e){return {id,h,status:"failed" as const,error:String(e).slice(0,400)};}
 });
 // Count every attempted hypothesis, including invalid/no-test ones, in this batch's family.
 const adjusted=holm(rows.map(r=>r.status==="completed"?(r.p??1):1));
 const ranked=rows.map((r,i)=>({...r,pAdjusted:adjusted[i]}));
 const candidates=ranked.filter(r=>r.status==="completed"&&r.excess>0&&r.stressExcess>0&&r.validation.drawdownPct<=controls[1].drawdownPct&&r.pAdjusted!==null&&r.pAdjusted<.05)
  .sort((a,b)=>(b.status==="completed"?b.excess:0)-(a.status==="completed"?a.excess:0)||a.id.localeCompare(b.id)).slice(0,2).map(r=>r.id);
 const results=ranked.map(r=>r.status==="completed"?{...r,observed:compact(run(r.h.strategy,p.observed))}:r);
 const identity={protocol:PROTOCOL,symbol:d.symbol,source:d.source,dataHash:d.sha256,plan:p,ids:hypotheses.map(h=>hypothesisId(h.strategy))};
 return {id:digest(identity),...identity,results,controls:controls.map(compact),candidates,aiCostUsd:0,classification:"exploratory" as const,promotionAllowed:false as const,limitations:["Historical partitions are observed, not independent confirmation.","Holm correction covers this batch only, not prior searches.","SPY buy-hold is not exposure matched. No alpha claim.","No intraday, shorting, realistic fills or LLM replay."]};
}
export type Frozen={protocol:string;symbol:string;strategy:StrategySpec;costBps:number;start:string;end:string;registeredAt:string;expectedSessions:string[];id:string};
export function freezeCandidate(symbol:string,strategy:StrategySpec,costBps:number,sessions:string[],now=new Date()):Frozen{
 if(!symbol||strategy.kind==="buy_hold"||sessions.length<60||sessions.length>252||sessions.some((s,i)=>!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s||s<=now.toISOString().slice(0,10)||(i>0&&s<=sessions[i-1])))throw Error("Prospective sessions must be future, unique and ordered");
 const start=sessions[0],end=sessions.at(-1)!;
 const s=canonicalSpec({strategy,start,end,costBps});
 const payload={protocol:PROTOCOL,symbol,strategy:s.strategy,costBps,start,end,registeredAt:now.toISOString(),expectedSessions:[...sessions]};
 return {...payload,id:digest(payload)};
}
export function evaluateFrozen(d:Dataset,f:Frozen){
 validateDataset(d);const {id,...payload}=f;
 if(digest(payload)!==id||f.protocol!==PROTOCOL||d.symbol!==f.symbol||f.registeredAt.slice(0,10)>=f.start)throw Error("Invalid frozen candidate");
 const actual=d.expectedSessions.filter(s=>s>=f.start&&s<=f.end);
 if(actual.length!==f.expectedSessions.length||actual.some((x,i)=>x!==f.expectedSessions[i]))return {status:"waiting_or_incomplete" as const,promotionAllowed:false as const};
 const a=runStrategyExperiment(d.bars,{strategy:f.strategy,start:f.start,end:f.end,costBps:f.costBps});
 const b=runStrategyExperiment(d.bars,{strategy:{kind:"buy_hold"},start:f.start,end:f.end,costBps:f.costBps});
 const test=outperformanceTest(paired(a,b));
 return {status:"review_only" as const,candidate:compact(a),control:compact(b),test,promotionAllowed:false as const,limitations:["Local registration is not tamper-proof or independently timestamped.","No family-wide prospective significance or exposure-matched control.","Human review only."]};
}
