import {runStrategyExperiment,type StrategySpec} from "./strategy-experiment";
import {validateDataset,proposalCatalog,hypothesisId,type Dataset} from "./research-protocol";
import {mean,blockBootstrapCI} from "./robust-analysis";
import {outperformanceTest} from "../metrics/significance";
function normalCdf(x:number){
 const a=Math.abs(x),t=1/(1+.2316419*a),density=Math.exp(-a*a/2)/Math.sqrt(2*Math.PI);
 const c=1-density*t*(.319381530+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));
 return x>=0?c:1-c;
}
function quantile(p:number){let l=-9,h=9;for(let i=0;i<60;i++){const m=(l+h)/2;if(normalCdf(m)<p)l=m;else h=m;}return (l+h)/2;}
// Bailey / Lopez de Prado DSR approximation. All Sharpe inputs use per-period units.
// Trial dependence and unknown prior searches invalidate a confirmatory interpretation.
export function deflatedSharpe(returns:readonly number[],trialSharpes:readonly number[]){
 if(returns.length<60||returns.some(r=>!Number.isFinite(r)||r<=-1)||trialSharpes.length<2||trialSharpes.some(s=>!Number.isFinite(s)))return null;
 const m=mean(returns),sd=Math.sqrt(mean(returns.map(r=>(r-m)**2)));if(sd<=0)return null;
 const sr=m/sd,skew=mean(returns.map(r=>((r-m)/sd)**3)),kurt=mean(returns.map(r=>((r-m)/sd)**4));
 const n=trialSharpes.length,tm=mean(trialSharpes),v=trialSharpes.reduce((s,x)=>s+(x-tm)**2,0)/(n-1);
 const gamma=.5772156649,threshold=Math.sqrt(v)*((1-gamma)*quantile(1-1/n)+gamma*quantile(1-1/(n*Math.E)));
 const denom=1-skew*sr+(kurt-1)*sr*sr/4;
 if(!Number.isFinite(denom)||denom<=0)return null;
 return {probability:normalCdf((sr-threshold)*Math.sqrt(returns.length-1)/Math.sqrt(denom)),thresholdPerPeriod:threshold,trials:n,assumption:"Independent zero-mean trial Sharpe approximation; descriptive only"};
}
type Config={evaluationStart:string;end:string;trainSessions:number;testSessions:number;costBps:number;stressBps:number;maxSleeves:number;maxWeight:number};
function liquidated(r:ReturnType<typeof runStrategyExperiment>,bps:number){const x=[...r.returns];if(r.fills.at(-1)?.side==="buy")x[x.length-1]=(1+x[x.length-1])*(1-bps/10000)-1;return x;}
function sleeves(xs:readonly (readonly number[])[],weights:readonly number[],n:number){
 const nav=weights.slice(),cash=1-weights.reduce((a,b)=>a+b,0);let prev=1;
 return Array.from({length:n},(_,i)=>{xs.forEach((r,j)=>{nav[j]*=1+r[i];});const next=cash+nav.reduce((a,b)=>a+b,0),ret=next/prev-1;prev=next;return ret;});
}
function stats(r:number[]){let nav=1,peak=1,dd=0;for(const v of r){nav*=1+v;peak=Math.max(peak,nav);dd=Math.max(dd,1-nav/peak);}const m=mean(r),sd=Math.sqrt(mean(r.map(v=>(v-m)**2)));return {returnPct:100*(nav-1),drawdownPct:100*dd,sharpe:sd>0?Math.sqrt(252)*m/sd:null,sessions:r.length};}
export function runWalkForward(d:Dataset,c:Config,strategies:readonly StrategySpec[]=proposalCatalog().map(h=>h.strategy)){
 validateDataset(d);
 const dates=d.expectedSessions,first=dates.indexOf(c.evaluationStart),last=dates.indexOf(c.end);
 if(!Number.isInteger(c.trainSessions)||c.trainSessions<60||!Number.isInteger(c.testSessions)||c.testSessions<20||first-c.trainSessions<253||last-first+1<2*c.testSessions||!Number.isInteger(c.maxSleeves)||c.maxSleeves<1||c.maxSleeves>5||!Number.isFinite(c.maxWeight)||c.maxWeight<=0||c.maxWeight>1||!Number.isInteger(c.costBps)||!Number.isInteger(c.stressBps)||c.costBps<0||c.stressBps<=c.costBps||c.stressBps>100||!strategies.length||strategies.length>100||new Set(strategies.map(hypothesisId)).size!==strategies.length)throw Error("Invalid walk-forward protocol");
 const results:number[]=[],stress:number[]=[],market:number[]=[],matched:number[]=[];
 const folds=[];
 const run=(strategy:StrategySpec,start:number,end:number,costBps:number)=>runStrategyExperiment(d.bars,{strategy,start:dates[start],end:dates[end],costBps});
 for(let i=first;i+c.testSessions-1<=last;i+=c.testSessions){
  const a=i-c.trainSessions,b=i-1,end=i+c.testSessions-1;
  const ranked=strategies.map(strategy=>({strategy,id:hypothesisId(strategy),result:run(strategy,a,b,c.costBps)}));
  const sharpes=ranked.map(r=>r.result.sharpe===null?null:r.result.sharpe/Math.sqrt(252));
  const selected=ranked.filter(r=>r.result.sharpe!==null&&r.result.sharpe>0&&r.result.drawdownPct<=20).sort((x,y)=>y.result.sharpe!-x.result.sharpe!||x.id.localeCompare(y.id)).slice(0,c.maxSleeves);
  const weights=selected.map(()=>Math.min(c.maxWeight,1/c.maxSleeves));
  const base=run({kind:"buy_hold"},i,end,c.costBps),control=liquidated(base,c.costBps);
  const exposure=selected.reduce((s,r,j)=>s+r.result.exposurePct/100*weights[j],0);
  const r=sleeves(selected.map(s=>liquidated(run(s.strategy,i,end,c.costBps),c.costBps)),weights,c.testSessions);
  const stressed=sleeves(selected.map(s=>liquidated(run(s.strategy,i,end,c.stressBps),c.stressBps)),weights,c.testSessions);
  results.push(...r);stress.push(...stressed);market.push(...control);matched.push(...control.map(x=>x*exposure));
  folds.push({trainStart:dates[a],trainEnd:dates[b],testStart:dates[i],testEnd:dates[end],selected:selected.map((s,j)=>({id:s.id,weight:weights[j],dsr:sharpes.every(x=>x!==null)?deflatedSharpe(s.result.returns,sharpes as number[]):null})),trainingExposure:exposure,test:stats(r)});
 }
 const active=results.map((v,i)=>v-market[i]),activeMatched=results.map((v,i)=>v-matched[i]);
 return {folds,portfolio:stats(results),stress:stats(stress),market:stats(market),matchedExposure:stats(matched),test:outperformanceTest(active),matchedTest:outperformanceTest(activeMatched),bootstrap:active.length>=60?blockBootstrapCI(active):null,promotionAllowed:false as const,classification:"exploratory" as const,limitations:["All historical data observed. No independent alpha evidence.","Fixed rule selection on trailing training windows; no tuning on each test fold.","Sleeves liquidated at fold boundaries with illustrative fees. Exposure control uses prior training exposure and does not model turnover.","No shorting, borrow, bid/ask or realistic fill model. DSR assumes independent trials and is diagnostic only."]};
}
