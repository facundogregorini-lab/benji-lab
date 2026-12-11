import {neweyWestSE,studentTUpperTail} from "../metrics/significance";
export const RESEARCH_PROTOCOL="allocation-sleeve-v1";
export const HOLDOUT_SESSIONS=252;
export const REPLAY_SESSIONS=20;
export const FAMILY_ALPHA=.05/4; // one preregistered candidate per agent in this protocol
export const KINDS=["fundamental","hybrid","john_daily","john_hourly"] as const;
export type Kind=typeof KINDS[number];
export type Point={date:string;champion:number;market:number};
export type Candidate={kind:Kind;allocationPct:number;rationale:string};
export function isCandidate(x:unknown):x is Candidate{
 if(!x||typeof x!=="object")return false;
 const a=x as Candidate;
 return KINDS.includes(a.kind)&&Number.isInteger(a.allocationPct)&&a.allocationPct>=50&&a.allocationPct<=95&&a.allocationPct%5===0&&typeof a.rationale==="string"&&a.rationale.trim().length>=20&&a.rationale.length<=700;
}
export function sleeve(points:Point[],pct:number,initial?:number){
 if(!Number.isInteger(pct)||pct<50||pct>95||pct%5!==0||points.length<2)throw Error("Invalid sleeve or points");
 if(points.some((p,i)=>!Number.isFinite(p.champion)||!Number.isFinite(p.market)||p.champion<=0||p.market<=0||(i>0&&p.date<=points[i-1].date)))throw Error("Invalid aligned equity series");
 const q=pct/100,base=initial??points[0].champion,bmBase=initial??points[0].market;
 if(base<=0||bmBase<=0)throw Error("Invalid initial value");
 const rows=points.map(p=>({date:p.date,champion:p.champion/base,challenger:1-q+q*p.champion/base,market:p.market/bmBase}));
 const seq=initial===undefined?rows:[{date:"",champion:1,challenger:1,market:1},...rows];
 const stat=(k:"champion"|"challenger"|"market")=>{
  let peak=1,dd=0;
  for(const p of seq){peak=Math.max(peak,p[k]);dd=Math.max(dd,1-p[k]/peak);}
  const returns=seq.slice(1).map((p,i)=>p[k]/seq[i][k]-1),mean=returns.reduce((a,b)=>a+b,0)/returns.length,sd=Math.sqrt(returns.reduce((a,b)=>a+(b-mean)**2,0)/returns.length);
  return {returnPct:100*(seq.at(-1)![k]-1),drawdownPct:100*dd,sharpe:sd>0?mean/sd*Math.sqrt(252):null};
 };
 const champion=stat("champion"),challenger=stat("challenger"),market=stat("market");
 const active=seq.slice(1).map((p,i)=>Math.log(p.challenger/seq[i].challenger)-Math.log(p.champion/seq[i].champion)),n=active.length,mean=active.reduce((a,b)=>a+b,0)/n,se=neweyWestSE(active);
 const p=n>=60&&se>0?Math.min(1,2*studentTUpperTail(Math.abs(mean/se),n-1)):null;
 return {start:points[0].date,end:points.at(-1)!.date,sessions:n,allocationPct:pct,champion,challenger,market,excessChampion:challenger.returnPct-champion.returnPct,excessMarket:challenger.returnPct-market.returnPct,p,meanDailyLogExcess:mean,points:rows};
}
export function promotionGate(result:ReturnType<typeof sleeve>){
 return result.sessions===HOLDOUT_SESSIONS&&result.p!==null&&result.p<FAMILY_ALPHA&&result.meanDailyLogExcess>0&&result.excessChampion>=1&&result.challenger.drawdownPct<=result.champion.drawdownPct;
}
