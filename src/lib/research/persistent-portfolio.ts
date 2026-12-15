import {digest} from "./research-protocol";
import {outperformanceTest} from "../metrics/significance";
import {fullFamilyAdjust,blockBootstrapCI} from "./robust-analysis";
import {SECTORS,type SectorPanel} from "./sector-panel";
type Spec={frequency:5|21|63;lookback:20|60|120;method:"momentum"|"risk_adjusted";top:3|5;weight:"equal"|"inverse_vol";regime:boolean};
type Control="spy"|"equal_sectors";
type R={returnPct:number;drawdownPct:number;sharpe:number|null;turnover:number;costPct:number;trades:number;returns:number[]};
const avg=(a:number[])=>a.reduce((s,x)=>s+x,0)/a.length;
function signal(p:SectorPanel,s:string,i:number,n:number){
 const a=p.series[s],m=a[i].close/a[i-n].close-1;
 const r=Array.from({length:20},(_,k)=>a[i-k].close/a[i-k-1].close-1),mean=avg(r),vol=Math.max(.0001,Math.sqrt(avg(r.map(x=>(x-mean)**2))));
 return {m,vol};
}
export function portfolioCatalog():Spec[]{
 const out:Spec[]=[];
 for(const frequency of [5,21,63] as const)for(const lookback of [20,60,120] as const)for(const method of ["momentum","risk_adjusted"] as const)for(const regime of [false,true])out.push({frequency,lookback,method,regime,top:3,weight:method==="momentum"?"equal":"inverse_vol"});
 return out;
}
export function simulatePersistent(p:SectorPanel,start:number,end:number,spec:Spec|Control,bps:number):R{
 if(!Number.isInteger(start)||start<121||end<start||end>=p.dates.length||!Number.isFinite(bps)||bps<0||bps>100)throw Error("Invalid portfolio window");
 let cash=1,previous=1,peak=1,dd=0,turnover=0,fees=0,trades=0;
 const holdings:Record<string,number>={},returns:number[]=[];
 const positions=spec==="spy"?["SPY"]:[...SECTORS];
 const cost=bps/10000;
 for(let i=start;i<=end;i++){
  const open=(s:string)=>p.series[s][i].open,close=(s:string)=>p.series[s][i].close;
  const before=cash+positions.reduce((v,s)=>v+(holdings[s]??0)*open(s),0);
  const rebalance=i===start||(typeof spec!=="string"&&(i-start)%spec.frequency===0)||(spec==="equal_sectors"&&(i-start)%21===0);
  if(rebalance){
   let weights:Record<string,number>={};
   if(spec==="spy")weights={SPY:1};
   else if(spec==="equal_sectors")weights=Object.fromEntries(positions.map(s=>[s,1/positions.length]));
   else if(!spec.regime||signal(p,"SPY",i-1,120).m>0){
    const ranked=positions.map(s=>({s,...signal(p,s,i-1,spec.lookback)})).sort((a,b)=>(spec.method==="momentum"?b.m-a.m:b.m/b.vol-a.m/a.vol)||a.s.localeCompare(b.s)).slice(0,spec.top);
    const raw=ranked.map(x=>spec.weight==="equal"?1:1/x.vol),total=raw.reduce((s,x)=>s+x,0);
    weights=Object.fromEntries(ranked.map((x,k)=>[x.s,raw[k]/total]));
   }
   // Solve target NAV net of turnover fees using bisection; only differences are traded.
   const old=Object.fromEntries(positions.map(s=>[s,(holdings[s]??0)*open(s)]));
   let lo=0,hi=before;
   for(let k=0;k<48;k++){const mid=(lo+hi)/2,fee=cost*positions.reduce((v,s)=>v+Math.abs(mid*(weights[s]??0)-old[s]),0);if(mid+fee>before)hi=mid;else lo=mid;}
   const after=lo;
   for(const s of positions){const target=after*(weights[s]??0),delta=target-old[s];if(Math.abs(delta)>1e-10){trades++;turnover+=Math.abs(delta)/before;fees+=Math.abs(delta)*cost;}holdings[s]=target/open(s);}
   cash=after*(1-Object.values(weights).reduce((s,x)=>s+x,0));
  }
  let nav=cash+positions.reduce((v,s)=>v+(holdings[s]??0)*close(s),0);
  if(i===end){const liquidation=positions.reduce((v,s)=>v+(holdings[s]??0)*close(s),0);fees+=liquidation*cost;turnover+=liquidation/nav;trades+=positions.filter(s=>(holdings[s]??0)>1e-10).length;nav-=liquidation*cost;}
  if(!Number.isFinite(nav)||nav<=0)throw Error("Invalid NAV");
  returns.push(nav/previous-1);previous=nav;peak=Math.max(peak,nav);dd=Math.max(dd,1-nav/peak);
 }
 const m=avg(returns),sd=Math.sqrt(avg(returns.map(x=>(x-m)**2)));
 return {returnPct:100*(previous-1),drawdownPct:100*dd,sharpe:sd>0?Math.sqrt(252)*m/sd:null,turnover,costPct:100*fees,trades,returns};
}
const compact=({returns,...r}:R)=>({...r,sessions:returns.length});
export function evaluatePersistent(p:SectorPanel){
 const split=p.dates.findIndex(d=>d>="2023-01-01"),devStart=121,end=p.dates.length-1;
 if(split-devStart<252||end-split<252)throw Error("Insufficient historical coverage");
 const catalog=portfolioCatalog();
 const benchmark=simulatePersistent(p,split,end,"spy",10),equal=simulatePersistent(p,split,end,"equal_sectors",10),stressBenchmark=simulatePersistent(p,split,end,"spy",25);
 const trials=catalog.map(spec=>{
  const id=digest(spec),development=simulatePersistent(p,devStart,split-1,spec,10),test=simulatePersistent(p,split,end,spec,10),stress=simulatePersistent(p,split,end,spec,25);
  const active=test.returns.map((v,i)=>Math.log1p(v)-Math.log1p(benchmark.returns[i])),t=outperformanceTest(active);
  return {id,spec,development:compact(development),test:compact(test),stress:compact(stress),excessPct:test.returnPct-benchmark.returnPct,stressExcessPct:stress.returnPct-stressBenchmark.returnPct,p:t.pValue,meanDailyExcess:t.meanDailyExcess,bootstrap:blockBootstrapCI(active,10,500)};
 });
 // Select development-only; historical evaluation is already observed and not confirmatory.
 const selected=[...trials].sort((a,b)=>(b.development.sharpe??-Infinity)-(a.development.sharpe??-Infinity)||a.id.localeCompare(b.id)).slice(0,3).map(x=>x.id);
 const adjusted=fullFamilyAdjust(trials.map(t=>t.p));
 const rows=trials.map((t,i)=>({...t,pAdjusted:adjusted[i],selectedOnDevelopment:selected.includes(t.id),eligibleForReview:selected.includes(t.id)&&adjusted[i]!=null&&adjusted[i]!<.05&&t.excessPct>=1&&t.stressExcessPct>0&&t.test.drawdownPct<=benchmark.drawdownPct}));
 return {protocol:"benji-persistent-sector-v1",panelId:p.id,classification:"exploratory",development:[p.dates[devStart],p.dates[split-1]],evaluation:[p.dates[split],p.dates[end]],benchmark:compact(benchmark),equalSector:compact(equal),stressBenchmark:compact(stressBenchmark),trials:rows,selected,eligible:rows.filter(t=>t.eligibleForReview).length,aiCostUsd:0,promotionAllowed:false,limitations:["Fixed surviving ETFs and adjusted historical prices; not independently audited PIT data","Prior close signal, next open fills, fractional shares, cash zero yield, illustrative costs; no bid-ask or impact model","Full family correction within these 36 trials only; previously observed period is exploratory"]};
}
