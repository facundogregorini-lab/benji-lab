/** Frozen original Ed model; historical membership and explicit session coverage. */
import type {FactorBar} from "./factor-backtest";
export type EdDay={date:string;members:number;rows:{symbol:string;m5:number;m20:number;m60:number;ret:number;bm:number}[]};
type Stats={n:number;y:number;sx:number[];ss:number[];xy:number[]};
const zero=():Stats=>({n:0,y:0,sx:[0,0,0],ss:[0,0,0],xy:[0,0,0]});
const avg=(a:number[])=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
export function edLongBacktest(bars:FactorBar[],spy:FactorBar[],members:(date:string)=>string[],start:string,end:string,minCoverage=.8){
 const sessions=spy.filter(b=>b.date<=end).sort((a,b)=>a.date.localeCompare(b.date));
 const bySymbol=new Map<string,Map<string,FactorBar>>();
 for(const b of bars){let m=bySymbol.get(b.symbol);if(!m){m=new Map();bySymbol.set(b.symbol,m);}m.set(b.date,b);}
 function* days():Generator<EdDay>{
 for(let i=61;i<sessions.length;i++){
  const s=sessions[i],universe=members(s.date),rows:EdDay["rows"]=[],window=sessions.slice(i-61,i+1);
  for(const symbol of universe){
   const h=bySymbol.get(symbol);if(!h)continue;
   const prev=window.map(x=>h.get(x.date));
   if(prev.some(b=>!b||b.open<=0||b.close<=0))continue;
   const b=prev[61]!,c=prev[60]!.close;
   rows.push({symbol,m5:c/prev[55]!.close-1,m20:c/prev[40]!.close-1,m60:c/prev[0]!.close-1,ret:b.close/b.open-1,bm:s.close/s.open-1});
  }
  yield {date:s.date,members:universe.length,rows};
 }}
 return edFromDays(days(),start,end,minCoverage);
}
export function edFromDays(days:Iterable<EdDay>,start:string,end:string,minCoverage=.8){
 const past=zero();let trainDays=0;const outcomes:{date:string;train_days:number;n:number;accuracy:number;brier:number;base_brier:number;up_rate:number;selected:number;net_excess:number|null;net_absolute:number|null;coverage:number}[]=[];
 let lastCoefficients:unknown=null;
 for(const day of days){
  const {rows,members}=day,n=rows.length;
  if(day.date> end)break;
  if(day.date>=start&&(n<100||n/members<minCoverage))throw Error("Incomplete Ed coverage "+day.date+": "+n+"/"+members);
  if(n<100)continue;
  const keys=["m5","m20","m60"] as const,rank=new Map(rows.map(r=>[r.symbol,[0,0,0]]));
  keys.forEach((k,j)=>{const sorted=[...rows].sort((a,b)=>a[k]-b[k]||a.symbol.localeCompare(b.symbol));let pos=0;for(let i=0;i<n;i++){if(i===0||sorted[i][k]!==sorted[i-1][k])pos=i;rank.get(sorted[i].symbol)![j]=pos/(n-1)-.5;}});
  const obs=rows.map(r=>({...r,x:rank.get(r.symbol)!,y:r.ret>r.bm?1:0}));
  if(day.date>=start){
   if(trainDays<100||past.n===0)throw Error("Insufficient Ed warm-up on "+day.date);
   const base=past.y/past.n,means=past.sx.map(x=>x/past.n),coef=past.xy.map((v,j)=>(v-past.sx[j]*past.y/past.n)/(past.ss[j]-past.sx[j]**2/past.n+.01*past.n));
   const pred=obs.map(r=>({...r,p:Math.max(.01,Math.min(.99,base+coef.reduce((s,b,j)=>s+b*(r.x[j]-means[j]),0)/3))})).sort((a,b)=>b.p-a.p||a.symbol.localeCompare(b.symbol));
   const selected=pred.slice(0,4).filter(r=>r.p>=.55);
   outcomes.push({date:day.date,train_days:trainDays,n,accuracy:avg(pred.map(r=>r.p===.5?.5:Number((r.p>.5)===(r.y===1))))!,brier:avg(pred.map(r=>(r.p-r.y)**2))!,base_brier:avg(pred.map(r=>(base-r.y)**2))!,up_rate:avg(pred.map(r=>r.y))!,selected:selected.length,net_excess:avg(selected.map(r=>r.ret-r.bm-.002)),net_absolute:avg(selected.map(r=>r.ret-.002)),coverage:n/members});
   lastCoefficients={base,m5:coef[0],m20:coef[1],m60:coef[2]};
  }
  for(const r of obs){past.n++;past.y+=r.y;for(let j=0;j<3;j++){past.sx[j]+=r.x[j];past.ss[j]+=r.x[j]**2;past.xy[j]+=r.x[j]*r.y;}}trainDays++;
 }
 if(!outcomes.length)throw Error("No evaluation sessions");
 const active=outcomes.filter(d=>d.selected>0);
 return {protocol:"ed-price-rank-walkforward-10y-v1",source:"Alpaca adjusted literal ticker history and historical membership",first_test:outcomes[0].date,last_test:outcomes.at(-1)!.date,test_sessions:outcomes.length,test_predictions:outcomes.reduce((s,r)=>s+r.n,0),first_train_sessions:outcomes[0].train_days,last_train_sessions:outcomes.at(-1)!.train_days,accuracy:avg(outcomes.map(r=>r.accuracy)),brier:avg(outcomes.map(r=>r.brier)),base_brier:avg(outcomes.map(r=>r.base_brier)),up_rate:avg(outcomes.map(r=>r.up_rate)),selected_signals:outcomes.reduce((s,r)=>s+r.selected,0),active_sessions:active.length,mean_net_excess:avg(active.map(r=>r.net_excess!)),mean_net_absolute:avg(active.map(r=>r.net_absolute!)),minCoverage:Math.min(...outcomes.map(r=>r.coverage)),last_coefficients:lastCoefficients,daily:outcomes,limitations:["Same expanding regularized rank model and fixed 55% threshold as original. No optimization.","Historical index membership is reconstructed, not an official index license; ticker reuse and delisting coverage remain risks.","Missing sessions/features excluded and coverage floor enforced per day. Forecast is relative intraday outcome, not portfolio return. 20 bps round trip.","Previously observed years are not a new holdout; no claim of alpha."]};
}
