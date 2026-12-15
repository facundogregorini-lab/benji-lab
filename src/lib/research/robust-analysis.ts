import {holm,neweyWestSE,studentTUpperTail} from "../metrics/significance";
export const mean=(x:readonly number[])=>x.reduce((a,b)=>a+b,0)/x.length;
function validate(a:readonly number[],b:readonly number[]){if(a.length!==b.length||a.length<60||a.some(x=>!Number.isFinite(x)||x<=-1)||b.some(x=>!Number.isFinite(x)||x<=-1))throw Error("Invalid aligned returns");}
export function matchedControl(strategy:readonly number[],market:readonly number[],exposure:number){
 validate(strategy,market);if(!Number.isFinite(exposure)||exposure<0||exposure>1)throw Error("Invalid fixed exposure");
 // Cash zero yield, fixed daily rebalanced exposure; turnover not modeled. Diagnostic only.
 const control=market.map(r=>r*exposure),active=strategy.map((r,i)=>r-control[i]);const m=mean(active),se=neweyWestSE(active);
 return {exposure,meanDailyExcess:m,p:se>0?studentTUpperTail(m/se,active.length-1):null,active,limitations:"Diagnostic fixed exposure, not transaction-cost matched"};
}
export function blockBootstrapCI(active:readonly number[],block=10,reps=1000,seed=12345){
 if(active.length<60||active.some(x=>!Number.isFinite(x))||!Number.isInteger(block)||block<2||block>active.length||!Number.isInteger(reps)||reps<100||reps>5000)throw Error("Invalid bootstrap");
 let state=seed>>>0;const random=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
 const samples:number[]=[];for(let i=0;i<reps;i++){let n=0,s=0;while(n<active.length){const start=Math.floor(random()*active.length);for(let j=0;j<block&&n<active.length;j++,n++)s+=active[(start+j)%active.length];}samples.push(s/n);}
 samples.sort((a,b)=>a-b);return {lower:samples[Math.floor(.025*reps)],upper:samples[Math.min(reps-1,Math.floor(.975*reps))],block,reps,seed};
}
export function fullFamilyAdjust(pValues:readonly (number|null)[]){if(!pValues.length||pValues.some(p=>p!==null&&(!Number.isFinite(p)||p<0||p>1)))throw Error("Invalid p-values");return holm(pValues.map(p=>p??1));}
export function fixedPortfolio(series:readonly (readonly number[])[],weights:readonly number[]){
 if(!series.length||weights.length!==series.length||weights.some(w=>!Number.isFinite(w)||w<0)||weights.reduce((s,w)=>s+w,0)>1+1e-10)throw Error("Invalid portfolio");
 const n=series[0].length;if(n<60||series.some(x=>x.length!==n||x.some(r=>!Number.isFinite(r)||r<=-1)))throw Error("Unaligned portfolio");
 const returns=Array.from({length:n},(_,i)=>series.reduce((s,x,j)=>s+x[i]*weights[j],0));
 let nav=1,peak=1,dd=0;for(const r of returns){nav*=1+r;peak=Math.max(peak,nav);dd=Math.max(dd,1-nav/peak);}
 return {returns,returnPct:(nav-1)*100,drawdownPct:dd*100,cashWeight:1-weights.reduce((s,w)=>s+w,0),promotionAllowed:false as const,limitations:"Fixed daily rebalancing diagnostic; no portfolio execution or rebalancing fees."};
}
