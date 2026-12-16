import {digest,SYMBOLS,type Dataset} from "./john-intraday";
import {outperformanceTest} from "../metrics/significance";
export const FACTOR_PROTOCOL="benji-factor-discovery-v1";
export const FEATURES=["momentum","last15","volatility","range","relativeVolume","closeLocation","reversal","volumeMomentum","rangeAdjustedMomentum","acceleration"] as const;
export type Feature=typeof FEATURES[number];
export type Spec={features:Feature[];model:"ridge"|"stump";horizon:60|120;thresholdBps:0|5|20};
export type Proposal={spec:Spec;reason:string;reject:string};
const mean=(a:number[])=>a.reduce((s,x)=>s+x,0)/a.length;
export function canonical(s:Spec):Spec{
 if(!s||Object.keys(s).length!==4||!Array.isArray(s.features)||s.features.length<1||s.features.length>6||new Set(s.features).size!==s.features.length||s.features.some(f=>!FEATURES.includes(f))||!["ridge","stump"].includes(s.model)||![60,120].includes(s.horizon)||![0,5,20].includes(s.thresholdBps))throw Error("Invalid factor specification");
 return {...s,features:[...s.features].sort()};
}
export const specId=(s:Spec)=>digest(canonical(s));
export const FIRST:Proposal={spec:canonical({features:["momentum","last15","volatility","range","relativeVolume","closeLocation"],model:"ridge",horizon:60,thresholdBps:0}),reason:"Referencia multifactorial: Ridge con seis señales causales y control momentum.",reject:"Rechazar si no mejora el retorno neto y el exceso pareado con costos base y estrés."};
type Row={symbol:string;x:Record<Feature,number>;y:number};
type Group={day:number;rows:Row[]};
function groups(d:Dataset,horizon:60|120,independent=false):Group[]{
 if(d.sessions.length!==(independent?137:107)||d.sessions[0].date!=="2026-06-01"||d.sessions[106]?.date!=="2026-10-30"||d.sessions.at(-1)?.date!==(independent?"2026-12-14":"2026-10-30")||digest({sessions:d.sessions,panel:d.panel})!==d.hash)throw Error("Frozen archive invalid");
 const g:Group[]=[];const hold=horizon/15;
 for(let day=0;day<d.sessions.length;day++){
  const len=d.panel.SPY[day].length;
  for(let i=3;i+3+hold<len;i+=hold){
   const rows=SYMBOLS.map(symbol=>{
    const a=d.panel[symbol][day],w=a.slice(i-3,i+1),prior=a.slice(0,i-3),ret=w.map(b=>b.c/b.o-1),m=w.at(-1)!.c/w[0].o-1,last=ret.at(-1)!,range=mean(w.map(b=>(b.h-b.l)/b.o)),vol=Math.log(mean(w.map(b=>b.v))/(prior.length?mean(prior.map(b=>b.v)):mean(w.map(b=>b.v))));
    const x={momentum:m,last15:last,volatility:Math.sqrt(mean(ret.map(x=>x*x))),range,relativeVolume:vol,closeLocation:(w.at(-1)!.c-w.at(-1)!.l)/Math.max(1e-8,w.at(-1)!.h-w.at(-1)!.l),reversal:-m,volumeMomentum:m*vol,rangeAdjustedMomentum:m/Math.max(1e-6,range),acceleration:last-mean(ret.slice(0,3))};
    const y=a[i+3+hold].o/a[i+3].o-1;if([...Object.values(x),y].some(v=>!Number.isFinite(v)))throw Error("Invalid observation");return {symbol,x,y};
   });g.push({day,rows});
  }
 }return g;
}
function fit(rows:Row[],s:Spec){
 const fs=s.features,mu=fs.map(f=>mean(rows.map(r=>r.x[f]))),sd=fs.map((f,i)=>Math.sqrt(mean(rows.map(r=>(r.x[f]-mu[i])**2)))||1),ym=mean(rows.map(r=>r.y));
 const x=(r:Row)=>fs.map((f,i)=>(r.x[f]-mu[i])/sd[i]);
 if(s.model==="stump"){
  // Shallow deterministic gradient-boosted stumps; not LightGBM/XGBoost.
  const xs=rows.map(x),res=rows.map(r=>r.y-ym),trees:{j:number;t:number;l:number;r:number}[]=[];
  for(let step=0;step<12;step++){let best:{j:number;t:number;l:number;r:number;loss:number}|null=null;
   for(let j=0;j<fs.length;j++)for(const t of [-1,0,1]){const l=res.filter((_,i)=>xs[i][j]<=t),r=res.filter((_,i)=>xs[i][j]>t);if(l.length<30||r.length<30)continue;const lm=mean(l),rm=mean(r),loss=l.reduce((a,v)=>a+(v-lm)**2,0)+r.reduce((a,v)=>a+(v-rm)**2,0);if(!best||loss<best.loss)best={j,t,l:lm*.2,r:rm*.2,loss};}
   if(!best)break;const b=best;trees.push(b);for(let i=0;i<res.length;i++)res[i]-=xs[i][b.j]<=b.t?b.l:b.r;
  }
  return (r:Row)=>{const a=x(r);return ym+trees.reduce((n,t)=>n+(a[t.j]<=t.t?t.l:t.r),0)};
 }
 const n=fs.length,m=Array.from({length:n},()=>Array<number>(n+1).fill(0));
 for(const r of rows){const a=x(r);for(let j=0;j<n;j++){for(let k=0;k<n;k++)m[j][k]+=a[j]*a[k];m[j][n]+=a[j]*(r.y-ym);}}
 for(let j=0;j<n;j++)m[j][j]+=10;
 for(let j=0;j<n;j++){let p=j;for(let k=j+1;k<n;k++)if(Math.abs(m[k][j])>Math.abs(m[p][j]))p=k;[m[j],m[p]]=[m[p],m[j]];const div=m[j][j];for(let k=j;k<=n;k++)m[j][k]/=div;for(let i=0;i<n;i++){if(i===j)continue;const z=m[i][j];for(let k=j;k<=n;k++)m[i][k]-=z*m[j][k];}}
 const coeff=m.map(row=>row[n]);return (r:Row)=>ym+x(r).reduce((a,v,i)=>a+v*coeff[i],0);
}
function stats(rs:number[]){let nav=1,peak=1,dd=0;for(const r of rs){nav*=1+r;peak=Math.max(peak,nav);dd=Math.max(dd,1-nav/peak);}return {returnPct:100*(nav-1),drawdownPct:100*dd};}
function evaluateFrozen(d:Dataset,raw:Spec,independent:boolean){
 const cutoff=independent?107:70,nSessions=independent?30:37,s=canonical(raw),g=groups(d,s.horizon,independent),train=g.filter(x=>x.day<cutoff).flatMap(x=>x.rows),test=g.filter(x=>x.day>=cutoff),predict=fit(train,s);
 const cash=()=>Array<number>(nSessions).fill(1),gross=cash(),net=cash(),stress=cash(),control=cash(),controlStress=cash(),allMomentum=cash(),ics:number[]=[];let trades=0,grossSum=0;
 for(const {day,rows} of test){
  const scored=rows.map(r=>({...r,p:predict(r)})).sort((a,b)=>b.p-a.p||a.symbol.localeCompare(b.symbol));
  const baseline=[...rows].sort((a,b)=>b.x.momentum-a.x.momentum||a.symbol.localeCompare(b.symbol));
  const actual=[...scored].sort((a,b)=>b.y-a.y||a.symbol.localeCompare(b.symbol)),rank=(a:typeof scored,key:"p"|"y",v:number)=>mean(a.map((r,i)=>r[key]===v?i:-1).filter(i=>i>=0));
  const rr=scored.map(r=>rank(scored,"p",r.p)),yy=scored.map(r=>rank(actual,"y",r.y)),rm=mean(rr),ym=mean(yy),den=Math.sqrt(rr.reduce((s,x,i)=>s+(x-rm)**2,0)*yy.reduce((s,x,i)=>s+(x-ym)**2,0));if(den>0)ics.push(rr.reduce((s,x,i)=>s+(x-rm)*(yy[i]-ym),0)/den);
  const l=scored[0],sh=scored.at(-1)!,cl=baseline[0],cs=baseline.at(-1)!,i=day-cutoff;
  const cost=(a:Row,b:Row,bps:number)=>bps/10000*(2+.5*(a.y+b.y));
  const cg=.5*(cl.y-cs.y);allMomentum[i]*=1+cg-cost(cl,cs,10);
  if((l.p-sh.p)*10000<s.thresholdBps||l.p===sh.p)continue;
  const gr=.5*(l.y-sh.y);trades++;grossSum+=gr;gross[i]*=1+gr;net[i]*=1+gr-cost(l,sh,10);stress[i]*=1+gr-cost(l,sh,25);control[i]*=1+cg-cost(cl,cs,10);controlStress[i]*=1+cg-cost(cl,cs,25);
 }
 const delta=net.map((v,i)=>v-control[i]),testStat=outperformanceTest(delta),n=stats(net.map(v=>v-1)),c=stats(control.map(v=>v-1)),st=stats(stress.map(v=>v-1)),cs=stats(controlStress.map(v=>v-1));
 const passes=trades>=Math.ceil(test.length/2)&&n.returnPct>0&&st.returnPct>0&&n.returnPct>c.returnPct&&st.returnPct>cs.returnPct;
 return {protocol:FACTOR_PROTOCOL,datasetHash:d.hash,spec:s,trainRows:train.length,validationSessions:nSessions,eligible:test.length,trades,rankIC:ics.length?mean(ics):null,grossBpsPerPair:trades?grossSum/trades*10000:null,gross:stats(gross.map(v=>v-1)),net:n,stress:st,matchedMomentum:c,matchedMomentumStress:cs,alwaysMomentum:stats(allMomentum.map(v=>v-1)),meanDailyExcess:testStat.meanDailyExcess,pExploratory:testStat.pValue,passesExploratoryGate:passes,promotionAllowed:false,classification:independent?"one_shot_historical_holdout":"exploratory",aiCostUsd:0,limitations:[independent?"Muestra histórica reservada de 30 sesiones; inferencia insuficiente para promoción. No equivale a evidencia prospectiva.":"Validación reutilizada; no confirmatoria. Holdout intacto.","Ranking long/short hipotético con 16 min de latencia, costos 10/25 bps por lado, sin disponibilidad de préstamo.","Modelos nativos Ridge y stumps, no réplica AlphaAgent ni RD-Agent."]};
}
export function evaluateFactors(d:Dataset,raw:Spec){return evaluateFrozen(d,raw,false);}
export function evaluateIndependentFactors(d:Dataset,raw:Spec){return evaluateFrozen(d,raw,true);}
export type Result=ReturnType<typeof evaluateFactors>;
export function candidates(s:Spec,seen:Spec[]):Spec[]{
 const used=new Set(seen.map(specId)),out:Spec[]=[];
 const add=(x:Spec)=>{const c=canonical(x),id=specId(c);if(!used.has(id)){used.add(id);out.push(c)}};
 add({...s,model:s.model==="ridge"?"stump":"ridge"});
 add({...s,horizon:s.horizon===60?120:60});
 for(const thresholdBps of [0,5,20] as const)add({...s,thresholdBps});
 for(const f of FEATURES.filter(f=>!s.features.includes(f))){if(s.features.length<6)add({...s,features:[...s.features,f]});for(const old of s.features)add({...s,features:s.features.map(x=>x===old?f:x)});}
 for(const old of s.features)if(s.features.length>1)add({...s,features:s.features.filter(x=>x!==old)});
 return out.slice(0,60);
}
