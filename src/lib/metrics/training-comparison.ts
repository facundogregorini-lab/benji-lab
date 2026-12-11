import {holm,neweyWestSE,studentTUpperTail} from "./significance";
export type Pair={date:string;a:number;b:number};
export type Comparison={n:number;delta:number|null;p:number|null;adjustedP:number|null;verdict:"Ganó"|"Perdió"|"No significativo"|"Datos insuficientes";mean:number|null};
export const CONFIDENCE=.90, MIN_SESSIONS=60;
export function pairedReturns(points:Pair[],initial?:number){
 const p=initial===undefined?points:[{date:"",a:initial,b:initial},...points];
 if(p.some((v,i)=>!Number.isFinite(v.a)||!Number.isFinite(v.b)||v.a<=0||v.b<=0||(i>0&&v.date<=p[i-1].date)))return [];
 return p.slice(1).map((v,i)=>Math.log(v.a/p[i].a)-Math.log(v.b/p[i].b));
}
export function compareSamples(samples:{values:number[];delta:number|null}[]):Comparison[]{
 const raw=samples.map(({values,delta})=>{
  const n=values.length,mean=n&&values.every(Number.isFinite)?values.reduce((s,x)=>s+x,0)/n:null;
  const se=mean!==null&&n>=MIN_SESSIONS?neweyWestSE(values):null;
  const p=se!==null&&se>0&&mean!==null?Math.min(1,2*studentTUpperTail(Math.abs(mean/se),n-1)):n>=MIN_SESSIONS&&values.every(v=>v===0)?1:null;
  return {n,mean,p,delta};
 });
 const adjusted=holm(raw.map(r=>r.p));
 return raw.map((r,i)=>{
  const adjustedP=adjusted[i];
  const verdict:Comparison["verdict"]=r.n<MIN_SESSIONS||r.p===null||r.delta===null?"Datos insuficientes":adjustedP!==null&&adjustedP<1-CONFIDENCE&&Math.sign(r.mean!)===Math.sign(r.delta)?r.delta>0?"Ganó":r.delta<0?"Perdió":"No significativo":"No significativo";
  return {...r,adjustedP,verdict};
 });
}
export function matchedWindow(test:Pair[],live:{date:string;value:number}[]){
 const m=new Map(live.map(p=>[p.date,p.value]));
 const matching=test.filter(p=>m.has(p.date));
 if(matching.length<2)return null;
 const first=test.findIndex(p=>p.date===matching[0].date),last=test.findIndex(p=>p.date===matching.at(-1)!.date);
 if(last-first+1!==matching.length)return null;
 const pairs=matching.map(p=>({date:p.date,a:p.a,b:m.get(p.date)!}));
 if(pairs.some(p=>!Number.isFinite(p.a)||!Number.isFinite(p.b)||p.a<=0||p.b<=0))return null;
 const a=pairs.at(-1)!.a/pairs[0].a-1,b=pairs.at(-1)!.b/pairs[0].b-1;
 const bm=matching.at(-1)!.b/matching[0].b-1;
 return {start:pairs[0].date,end:pairs.at(-1)!.date,n:pairs.length-1,test:a*100,live:b*100,market:bm*100,delta:(a-b)*100,values:pairedReturns(pairs)};
}
