import {createHash} from "node:crypto";
import {outperformanceTest} from "../metrics/significance";
export const SYMBOLS=["SPY","QQQ","IWM","GLD","TLT"] as const;
export const START="2026-06-01",END="2026-12-14",PROTOCOL="john-intraday-sequential-v1";
export type Session={date:string;open:string;close:string};
export type Bar={t:string;o:number;h:number;l:number;c:number;v:number};
export type Spec={frequency:15|60;horizon:60|240;kind:"momentum"|"reversal"|"volume_momentum";threshold:0|5|15};
export type Proposal={spec:Spec;reason:string;rejectionCriterion:string};
export const FIRST:Proposal={spec:{frequency:60,horizon:60,kind:"momentum",threshold:0},reason:"Referencia sencilla y falsable: la dirección de la última hora persiste durante la siguiente hora disponible. No es el replay del John productivo.",rejectionCriterion:"Sin ventaja neta frente al control long de igual horizonte o con costos de estrés."};
export const digest=(x:unknown)=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const ny=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const parts=(t:string)=>{const p=Object.fromEntries(ny.formatToParts(new Date(t)).map(x=>[x.type,x.value]));return {date:p.year+"-"+p.month+"-"+p.day,minute:Number(p.hour)*60+Number(p.minute)}};
const minute=(s:string)=>{if(!/^\d{2}:\d{2}$/.test(s))throw Error("Invalid calendar time");const [h,m]=s.split(":").map(Number);if(h>23||m>59)throw Error("Invalid calendar time");return h*60+m};
const mean=(a:number[])=>a.reduce((s,x)=>s+x,0)/a.length;
export function partition(calendar:Session[]){
 const s=[...calendar].sort((a,b)=>a.date.localeCompare(b.date));
 if(s.length!==137||s[0].date!==START||s.at(-1)?.date!==END||new Set(s.map(x=>x.date)).size!==137||s.some(x=>minute(x.open)!==570||![780,960].includes(minute(x.close))))throw Error("Calendar verification failed");
 return {development:s.slice(0,70),validation:s.slice(70,107),holdout:s.slice(107)};
}
export function normalize(data:Record<string,Bar[]>,sessions:Session[]){
 const map=new Map(sessions.map(s=>[s.date,s])),panel:Record<string,Bar[][]>={};
 for(const symbol of SYMBOLS){
  const days=new Map<string,Bar[]>();
  for(const b of data[symbol]??[]){
   const {date,minute:m}=parts(b.t),s=map.get(date);if(!s)continue;
   if(m<minute(s.open)||m+15>minute(s.close))continue;
   if((m-minute(s.open))%15!==0||Date.parse(b.t)%900000!==0||[b.o,b.h,b.l,b.c,b.v].some(x=>!Number.isFinite(x)||x<=0)||b.h<Math.max(b.o,b.c,b.l)||b.l>Math.min(b.o,b.c,b.h))throw Error("Invalid OHLCV");
   const a=days.get(date)??[];a.push(b);days.set(date,a);
  }
  panel[symbol]=sessions.map(s=>{const a=(days.get(s.date)??[]).sort((x,y)=>Date.parse(x.t)-Date.parse(y.t));if(a.length!==(minute(s.close)-minute(s.open))/15||a.some((b,i)=>parts(b.t).minute!==minute(s.open)+i*15))throw Error("Incomplete session "+symbol+" "+s.date);return a});
 }
 return {sessions,panel,hash:digest({sessions,panel})};
}
export type Dataset=ReturnType<typeof normalize>;
export function validateSpec(s:Spec){if(![15,60].includes(s.frequency)||![60,240].includes(s.horizon)||!["momentum","reversal","volume_momentum"].includes(s.kind)||![0,5,15].includes(s.threshold)||Object.keys(s).length!==4)throw Error("Invalid strategy");}
export function specId(s:Spec){validateSpec(s);return digest([s.frequency,s.horizon,s.kind,s.threshold]);}
export function oneChange(a:Spec,b:Spec){return (["frequency","horizon","kind","threshold"] as const).filter(k=>a[k]!==b[k]).length===1;}
export function simulate(d:Dataset,spec:Spec,costBps=10){
 validateSpec(spec);if(!Number.isFinite(costBps)||costBps<0||costBps>100)throw Error("Invalid costs");
 const daily:number[]=[],matched:number[]=[],stress:number[]=[],buyHold:number[]=[];
 let trades=0,wins=0,correct=0,shorts=0,eligible=0,totalNet=0;
 for(let day=0;day<d.sessions.length;day++){
  let ret=0,ctl=0,st=0,bh=0;
  for(const symbol of SYMBOLS){
   const a=d.panel[symbol][day],stride=spec.frequency/15,hold=spec.horizon/15;
   let free=0,nav=1,longNav=1,stressNav=1;
   bh+=(a.at(-1)!.c/a[0].o-1-2*costBps/10000)/SYMBOLS.length;
   for(let i=stride-1;i<a.length;i+=stride){
    // Closed candle followed by 16 minute feed delay: first eligible 15m open.
    const entry=i+3,exit=entry+hold;
    if(entry<free||exit>=a.length)continue;
    eligible++;
    const move=a[i].c/a[i-stride+1].o-1;
    if(Math.abs(move)*10000<spec.threshold||move===0)continue;
    if(spec.kind==="volume_momentum"){
     const prior=a.slice(0,i-stride+1);if(prior.length<stride||mean(a.slice(i-stride+1,i+1).map(b=>b.v))<1.2*mean(prior.map(b=>b.v)))continue;
    }
    const direction=Math.sign(move)*(spec.kind==="reversal"?-1:1);
    const ratio=a[exit].o/a[entry].o,gross=direction*(ratio-1);
    const net=gross-(1+ratio)*costBps/10000;
    const stressed=gross-(1+ratio)*25/10000;
    const long=ratio-1-(1+ratio)*costBps/10000;
    if(net<=-1||stressed<=-1||long<=-1)throw Error("Unbounded hypothetical loss");
    nav*=1+net;longNav*=1+long;stressNav*=1+stressed;
    trades++;if(net>0)wins++;if(gross>0)correct++;if(direction<0)shorts++;totalNet+=net;free=exit;
   }
   ret+=(nav-1)/SYMBOLS.length;ctl+=(longNav-1)/SYMBOLS.length;st+=(stressNav-1)/SYMBOLS.length;
  }
  daily.push(ret);matched.push(ctl);stress.push(st);buyHold.push(bh);
 }
 const stats=(rs:number[])=>{let nav=1,peak=1,dd=0;for(const r of rs){nav*=1+r;peak=Math.max(peak,nav);dd=Math.max(dd,1-nav/peak);}return {returnPct:100*(nav-1),drawdownPct:100*dd};};
 const test=outperformanceTest(daily.map((r,i)=>r-matched[i]));
 return {sessions:d.sessions.length,start:d.sessions[0].date,end:d.sessions.at(-1)!.date,eligible,trades,shorts,winRate:trades?wins/trades:null,directionalAccuracy:trades?correct/trades:null,netBpsPerTrade:trades?10000*totalNet/trades:null,portfolio:stats(daily),matched:stats(matched),stress:stats(stress),buyHold:stats(buyHold),pValue:test.pValue,meanDailyExcess:test.meanDailyExcess,classification:"exploratory" as const,promotionAllowed:false as const};
}
function slice(d:Dataset,a:number,b:number){const sessions=d.sessions.slice(a,b),panel=Object.fromEntries(SYMBOLS.map(s=>[s,d.panel[s].slice(a,b)]));return {sessions,panel,hash:digest({sessions,panel})};}
export function evaluate(d:Dataset,s:Spec){
 if(d.sessions.length!==107||d.sessions[0].date!==START)throw Error("Expected only development and validation sessions; holdout sealed");
 return {all:simulate(d,s),development:simulate(slice(d,0,70),s),validation:simulate(slice(d,70,107),s),datasetHash:d.hash,aiCostUsd:0,limitations:["Historical exploration, not proof of alpha. 30 sessions reserved and never loaded.","Five equal sleeves reset to equal weights each morning; hypothetical short fills, no borrow/locate availability or quotes; 10/25 bps each side.","Daily aggregation captures same-day cross-asset dependence; drawdown marked at end of session; no exact John LLM replay."]};
}
export type Result=ReturnType<typeof evaluate>;
export function nextDeterministic(s:Spec,r:Result,seen:Spec[]):Proposal|null{
 const variants:Proposal[]=[
 {spec:{...s,threshold:5},reason:"Filtrar movimientos pequeños: el costo por vuelta puede absorber señales débiles. Comparar expectativa neta y cantidad de operaciones.",rejectionCriterion:"No mejora expectativa neta y exceso frente al control en validación."},
 {spec:{...s,kind:"reversal"},reason:"Contrastar reversión frente a persistencia cuando los movimientos horarios no se sostienen.",rejectionCriterion:"No mejora exceso neto en validación."},
 {spec:{...s,frequency:15},reason:"Evaluar una actualización más frecuente manteniendo el mismo horizonte y latencia.",rejectionCriterion:"Más rotación sin mejora neta en validación."},
 {spec:{...s,kind:"volume_momentum"},reason:"Exigir volumen relativo antes de entrar para evaluar si reduce señales de baja calidad.",rejectionCriterion:"No mejora retorno neto bajo costos base y estrés."},
 {spec:{...s,horizon:240},reason:"Evaluar si un horizonte mayor compensa la latencia y reduce rotación.",rejectionCriterion:"No mejora expectativa neta con suficiente actividad."},
 {spec:{...s,threshold:15},reason:"Aumentar el movimiento mínimo exigido y comprobar si el ahorro de costos supera la reducción de oportunidades.",rejectionCriterion:"No mejora exceso neto o la muestra se vuelve demasiado escasa."}];
 const ids=new Set(seen.map(specId));
 const valid=variants.filter(p=>oneChange(s,p.spec)&&!ids.has(specId(p.spec)));
 const prefer=r.validation.netBpsPerTrade!==null&&r.validation.netBpsPerTrade<0?valid.find(p=>p.spec.threshold!==s.threshold):null;
 return prefer??valid[0]??null;
}
