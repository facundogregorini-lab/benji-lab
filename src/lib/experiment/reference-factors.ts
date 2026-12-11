import {holm,neweyWestSE,studentTUpperTail} from "../metrics/significance";
import {Ridge4,rank01,dot,COMBINED_PROTOCOL} from "./reference-ridge";
import type {FactorBar} from "./factor-backtest";
export const FACTOR_PROTOCOL="reference-price-factors-v1";
export const FACTORS=[
 {id:"momentum_12_1",name:"Momentum 12–1",source:"https://www.aqr.com/Insights/Datasets/Value-and-Momentum-Everywhere-Factors-Monthly",definition:"Close t−21 / close t−252 − 1; approximate trading-session convention"},
 {id:"momentum_3m",name:"Momentum 3 meses",source:"https://github.com/microsoft/qlib",definition:"Close t−1 / close t−64 − 1; native reference, not Alpha158 replication"},
 {id:"reversal_1m",name:"Reversión 1 mes",source:"https://github.com/OpenSourceAP/CrossSection",definition:"Negative close t−1 / close t−22 return"},
 {id:"low_vol_3m",name:"Baja volatilidad 3 meses",source:"https://www.aqr.com/Insights/Research/Journal-Article/Buffetts-Alpha",definition:"Negative standard deviation of 63 close-to-close log returns; not a replication of BAB or QMJ"}
] as const;
type Daily={date:string;n:number;coverage:number;missingOutcomes:number;fractionAboveMarket:number;randomTopMean:number;signals:{id:string;rankIC:number|null;top:number;bottom:number;grossExcess:number;netExcess:number;randomExcess:number}[]};
const mean=(a:number[])=>a.reduce((s,x)=>s+x,0)/a.length;
function ranks(a:number[]){
 const sorted=a.map((v,i)=>({v,i})).sort((x,y)=>x.v-y.v||x.i-y.i),out=Array(a.length).fill(0) as number[];
 for(let i=0;i<sorted.length;){let j=i+1;while(j<sorted.length&&sorted[j].v===sorted[i].v)j++;for(let k=i;k<j;k++)out[sorted[k].i]=(i+j-1)/2;i=j;}return out;
}
function corr(a:number[],b:number[]){const x=ranks(a),y=ranks(b),mx=mean(x),my=mean(y);let xy=0,xx=0,yy=0;for(let i=0;i<x.length;i++){const dx=x[i]-mx,dy=y[i]-my;xy+=dx*dy;xx+=dx*dx;yy+=dy*dy;}return xx&&yy?xy/Math.sqrt(xx*yy):null;}
function rng(seed:number){return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};}
export function referenceFactorStudy(bars:FactorBar[],spy:FactorBar[],members:(date:string)=>string[],start="2017-02-01",end="2026-12-08",minCoverage=.8,horizon=1,combine=false){
 if(![1,5,20].includes(horizon))throw Error("Unsupported fixed horizon");
 const protocol=combine?COMBINED_PROTOCOL+"-h"+horizon:horizon===1?FACTOR_PROTOCOL:"reference-price-factors-h"+horizon+"-v1";
 const model=new Ridge4(),warm=Math.ceil(504/horizon);
 const ml:{date:string;n:number;trainCohorts:number;coefficients:number[];rankIC:number|null;top:number;random:number;equal:number;market:number;costBps:number}[]=[];
 const sessions=spy.filter(b=>b.date<=end).sort((a,b)=>a.date.localeCompare(b.date)),dates=sessions.map(b=>b.date),idx=new Map(dates.map((d,i)=>[d,i]));
 const data=new Map<string,{o:Float64Array;c:Float64Array}>();
 for(const b of bars){const i=idx.get(b.date);if(i===undefined||!Number.isFinite(b.open)||!Number.isFinite(b.close)||b.open<=0||b.close<=0)continue;let a=data.get(b.symbol);if(!a){a={o:new Float64Array(dates.length),c:new Float64Array(dates.length)};data.set(b.symbol,a);}if(a.c[i])throw Error("Duplicate bar");a.o[i]=b.open;a.c[i]=b.close;}
 const daily:Daily[]=[];
 const first=dates.indexOf(start);if(first<252||dates.at(-1)!==end)throw Error("Incomplete reference calendar");
 const cohorts=Math.floor((dates.length-first)/horizon);
 for(let i=first;i+horizon<=dates.length;i+=horizon){
  const date=dates[i];
  // Universe and signals use prior completed session. Never choose candidates using their outcome.
  const universe=members(dates[i-1]);
  const available:{symbol:string;score:number[];outcome:number|null}[]=[];
  for(const symbol of universe){
   const a=data.get(symbol);if(!a)continue;
   const c=a.c; if(!c[i-1]||!c[i-21]||!c[i-252]||!c[i-22]||!c[i-64])continue;
   let sum=0,ss=0,valid=true;
   for(let j=i-63;j<i;j++){if(!c[j]||!c[j-1]){valid=false;break;}const x=Math.log(c[j]/c[j-1]);sum+=x;ss+=x*x;}
   if(!valid)continue;
   const score=[c[i-21]/c[i-252]-1,c[i-1]/c[i-64]-1,1-c[i-1]/c[i-22],-Math.sqrt(Math.max(0,ss/63-(sum/63)**2))];
   if(!score.every(Number.isFinite))continue;
   let complete=!!a.o[i];for(let j=i;j<i+horizon;j++)if(!c[j]){complete=false;break;}
   available.push({symbol,score,outcome:complete?c[i+horizon-1]/a.o[i]-1:null});
  }
  const coverage=available.length/universe.length;if(coverage<minCoverage||available.length<100)throw Error("Reference feature coverage "+date+" "+coverage);
  // Complete-case diagnostics only: rank before labels, then audit absent outcomes. A missing selected return is NOT zero.
  const observed=available.filter(r=>r.outcome!==null);
  if(observed.length/available.length<.98)throw Error("Missing outcome coverage "+date);
  const market=mean(observed.map(r=>r.outcome!)),k=Math.floor(available.length/5);
  const random=rng(Number(date.replaceAll("-",""))),randomReturns:number[]=[];
  for(let draw=0;draw<32;draw++){const pool=[...available];for(let j=0;j<k;j++){const t=j+Math.floor(random()*(pool.length-j));[pool[j],pool[t]]=[pool[t],pool[j]];}const obs=pool.slice(0,k).flatMap(r=>r.outcome===null?[]:[r.outcome]);if(obs.length/k<.95)throw Error("Random sample coverage "+date);randomReturns.push(mean(obs));}
  const randomTopMean=mean(randomReturns);
  const signals=FACTORS.map((f,j)=>{
   const sorted=[...available].sort((a,b)=>b.score[j]-a.score[j]||a.symbol.localeCompare(b.symbol));
   const top=sorted.slice(0,k).flatMap(r=>r.outcome===null?[]:[r.outcome]),bottom=sorted.slice(-k).flatMap(r=>r.outcome===null?[]:[r.outcome]);
   if(top.length/k<.95||bottom.length/k<.95)throw Error("Factor cohort missing outcomes "+date+" "+f.id);
   const t=mean(top),b=mean(bottom);
   return {id:f.id,rankIC:corr(observed.map(r=>r.score[j]),observed.map(r=>r.outcome!)),top:t,bottom:b,grossExcess:t-market,netExcess:t-market-.002,randomExcess:t-randomTopMean};
  });
  daily.push({date,n:available.length,coverage,missingOutcomes:available.length-observed.length,fractionAboveMarket:observed.filter(r=>r.outcome!>market).length/observed.length,randomTopMean,signals});
  if(combine){
   const ranked=FACTORS.map((_,j)=>rank01(available.map(r=>r.score[j])));
   const x=available.map((_,i)=>ranked.map(v=>v[i]));
   const coef=model.coefficients();
   if(model.cohorts>=warm&&coef){
    const prediction=x.map(v=>dot(v,coef)),equal=x.map(v=>mean(v));
    const topOf=(scores:number[])=>{
     const selected=available.map((r,i)=>({...r,s:scores[i]})).sort((a,b)=>b.s-a.s||a.symbol.localeCompare(b.symbol)).slice(0,k);
     const obs=selected.flatMap(r=>r.outcome===null?[]:[r.outcome]);if(obs.length/k<.95)throw Error("Combined cohort missing outcomes "+date);return mean(obs);
    };
    const observedIndices=available.flatMap((r,i)=>r.outcome===null?[]:[i]);
    ml.push({date,n:available.length,trainCohorts:model.cohorts,coefficients:coef,rankIC:corr(observedIndices.map(i=>prediction[i]),observedIndices.map(i=>available[i].outcome!)),top:topOf(prediction),random:randomTopMean,equal:topOf(equal),market,costBps:20});
   }
   // This cohort's labels mature only at its end. The next cohort starts thereafter.
   const train=available.flatMap((r,i)=>r.outcome===null?[]:[{x:x[i],y:r.outcome}]);
   model.observe(train.map(r=>r.x),train.map(r=>r.y));
  }
 }
 if(!daily.length||daily[0].date!==start||daily.length!==cohorts)throw Error("Incomplete reference study");
 const summaries=FACTORS.map((f,j)=>{
  const x=daily.map(d=>d.signals[j]),a=x.map(s=>s.randomExcess),se=neweyWestSE(a),m=mean(a),p=se>0?Math.min(1,2*studentTUpperTail(Math.abs(m/se),a.length-1)):null;
  const ic=x.flatMap(s=>s.rankIC===null?[]:[s.rankIC]);
  return {...f,rankIC:ic.length?mean(ic):null,topMinusBottomBps:mean(x.map(s=>s.top-s.bottom))*10000,grossExcessBps:mean(x.map(s=>s.grossExcess))*10000,netExcessBps:mean(x.map(s=>s.netExcess))*10000,randomExcessBps:m*10000,p};
 });
 const adj=holm(summaries.map(s=>s.p));
 const combined=combine?(()=>{
  if(ml.length!==cohorts-warm||ml.length<20)throw Error("Insufficient combined holdout cohorts");
  const comparisons=["random","equal","market"].map(key=>{
   const a=ml.map(d=>d.top-d[key as "random"|"equal"|"market"]),m=mean(a),se=neweyWestSE(a);
   return {control:key,excessBps:m*10000,p:se>0?Math.min(1,2*studentTUpperTail(Math.abs(m/se),a.length-1)):null};
  });
  const ic=ml.flatMap(d=>d.rankIC===null?[]:[d.rankIC]);
  return {trainCohorts:warm,testCohorts:ml.length,testStart:ml[0].date,rankIC:ic.length?mean(ic):null,comparisons,netVsMarketBps:comparisons[2].excessBps-20,observations:ml.reduce((n,d)=>n+d.n,0),daily:ml};
 })():null;
 return {combined,protocol,start,end:dates[first+cohorts*horizon-1],horizon,unusedTailSessions:dates.length-first-cohorts*horizon,sessions:daily.length,observations:daily.reduce((n,d)=>n+d.n,0),minCoverage:Math.min(...daily.map(d=>d.coverage)),missingOutcomes:daily.reduce((n,d)=>n+d.missingOutcomes,0),meanFractionAboveMarket:mean(daily.map(d=>d.fractionAboveMarket)),factors:summaries.map((s,i)=>({...s,adjustedP:adj[i]})),daily,limitations:["Exploratory "+horizon+"-session non-overlapping open-to-final-close ranking diagnostics, not a portfolio backtest, no new holdout.","Same known universe, same top-quintile count, 32 fixed-seed random selections per date. Outcome missingness is audited; complete-case means are not executable returns.","Equal-weight cohort universe benchmark, not SPY. Net excess subtracts illustrative 20 bps round trip per cohort; random control shares that cost, so it cancels in the paired difference.","Price-only reference factors; not Qlib Alpha158, AQR QMJ, BAB, or full RD-Agent. Adjusted historical prices may contain retrospective vendor adjustments; ticker identity remains a limitation.","Jan 2016 warm-up limits evaluation to Feb 2017 onward. No parameter search or production promotion."]};
}
