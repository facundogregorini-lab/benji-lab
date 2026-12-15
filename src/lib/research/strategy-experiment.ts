import {createHash} from "node:crypto";

// Offline, exploratory long/cash research. No I/O, AI, credentials or order execution.
export type ResearchBar={date:string;open:number;close:number};
export type StrategySpec=
 |{kind:"buy_hold"}
 |{kind:"trend";lookback:number}
 |{kind:"momentum";lookback:number}
 |{kind:"mean_reversion";lookback:number;entryPct:number}
 |{kind:"regime";lookback:number;entryPct:number};
export type ExperimentSpec={strategy:StrategySpec;start:string;end:string;costBps:number};
const version="benji-offline-daily-v2";
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const dateOk=(d:string)=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const integer=(n:number,min:number,max:number)=>Number.isInteger(n)&&n>=min&&n<=max;
function exactKeys(x:object,keys:string[]){if(Object.keys(x).sort().join(",")!==keys.sort().join(","))throw Error("Unexpected configuration fields");}
export function canonicalSpec(s:ExperimentSpec):ExperimentSpec{
 exactKeys(s,["strategy","start","end","costBps"]);
 if(!dateOk(s.start)||!dateOk(s.end)||s.start>s.end||!integer(s.costBps,0,100))throw Error("Invalid dates or cost");
 const k=s.strategy;let strategy:StrategySpec;
 switch(k.kind){
 case "buy_hold":exactKeys(k,["kind"]);strategy={kind:k.kind};break;
 case "trend":case "momentum":
  exactKeys(k,["kind","lookback"]);if(!integer(k.lookback,2,252))throw Error("Invalid lookback");strategy={kind:k.kind,lookback:k.lookback};break;
 case "mean_reversion":case "regime":
  exactKeys(k,["kind","lookback","entryPct"]);if(!integer(k.lookback,2,252)||!integer(k.entryPct,1,20))throw Error("Invalid mean reversion");strategy={kind:k.kind,lookback:k.lookback,entryPct:k.entryPct};break;
 default:throw Error("Unsupported strategy");
 }
 return {strategy,start:s.start,end:s.end,costBps:s.costBps};
}
export function runStrategyExperiment(input:readonly ResearchBar[],raw:ExperimentSpec){
 const spec=canonicalSpec(raw),bars=input.filter(b=>b.date<=spec.end).map(b=>({date:b.date,open:b.open,close:b.close}));
 if(bars.some((b,i)=>!dateOk(b.date)||!Number.isFinite(b.open)||!Number.isFinite(b.close)||b.open<=0||b.close<=0||(i>0&&b.date<=bars[i-1].date)))throw Error("Invalid or unsorted input");
 const first=bars.findIndex(b=>b.date>=spec.start),k=spec.strategy,lookback=k.kind==="buy_hold"?0:k.lookback;
 if(first<lookback+1||bars.length-first<20)throw Error("Insufficient warmup or evaluation sessions");
 const prefix=[0];for(const b of bars)prefix.push(prefix[prefix.length-1]+b.close);
 let cash=10000,qty=0,nav=10000,peak=nav,drawdown=0,transactions=0,exposed=0,fees=0;
 const returns:number[]=[];const fills:{date:string;signalDate:string;side:"buy"|"sell";price:number}[]=[];
 const fee=spec.costBps/10000;
 for(let i=first;i<bars.length;i++){
  const b=bars[i],prior=bars[i-1].close;let target:boolean;
  // All features use only bars before the execution bar.
  switch(k.kind){
   case "buy_hold":target=true;break;
   case "trend":target=prior>=(prefix[i]-prefix[i-k.lookback])/k.lookback;break;
   case "momentum":target=prior>bars[i-1-k.lookback].close;break;
   case "regime":{const avg=(prefix[i]-prefix[i-k.lookback])/k.lookback;const change=prior/bars[i-1-k.lookback].close-1;target=change>=0?prior>=avg:qty>0?prior<avg:prior<=avg*(1-k.entryPct/100);break;}
   case "mean_reversion":{const avg=(prefix[i]-prefix[i-k.lookback])/k.lookback;target=qty>0?prior<avg:prior<=avg*(1-k.entryPct/100);break;}
  }
  if(target&&qty===0){qty=cash/(b.open*(1+fee));fees+=qty*b.open*fee;cash=0;transactions++;fills.push({date:b.date,signalDate:bars[i-1].date,side:"buy",price:b.open});}
  if(!target&&qty>0){fees+=qty*b.open*fee;cash=qty*b.open*(1-fee);qty=0;transactions++;fills.push({date:b.date,signalDate:bars[i-1].date,side:"sell",price:b.open});}
  if(qty>0)exposed++;
  const next=cash+qty*b.close;if(!Number.isFinite(next)||next<=0)throw Error("Invalid NAV");
  returns.push(next/nav-1);nav=next;peak=Math.max(peak,nav);drawdown=Math.max(drawdown,1-nav/peak);
 }
 const sessions=returns.length,mean=returns.reduce((a,b)=>a+b,0)/sessions,sd=Math.sqrt(returns.reduce((a,b)=>a+(b-mean)**2,0)/sessions);
 const dataHash=hash(bars),experimentId=hash({version,spec,dataHash});
 return {version,experimentId,dataHash,spec,sessions,firstDate:bars[first].date,lastDate:bars[bars.length-1].date,returnPct:100*(nav/10000-1),drawdownPct:100*drawdown,sharpe:sd>0?Math.sqrt(252)*mean/sd:null,exposurePct:100*exposed/sessions,transactions,feesUsd:fees,returns,fills,fidelity:"exploratory" as const,promotionAllowed:false as const};
}
export function runExperimentBatch(input:readonly ResearchBar[],specs:readonly ExperimentSpec[]){
 if(!specs.length||specs.length>100)throw Error("Batch limit 1–100");
 // Reject duplicate hypotheses before computation. No automatic winner selection.
 const normalized=specs.map(canonicalSpec);
 if(new Set(normalized.map(hash)).size!==normalized.length)throw Error("Duplicate experiment");
 return normalized.map(s=>runStrategyExperiment(input,s));
}
