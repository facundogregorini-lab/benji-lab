/** Fixed, expanding-window ridge. Training labels must have matured before prediction. */
export const COMBINED_PROTOCOL="reference-multifactor-ridge-v1";
export function rank01(values:number[]){
 const s=values.map((v,i)=>({v,i})).sort((a,b)=>a.v-b.v||a.i-b.i),r=new Array<number>(s.length);
 for(let i=0;i<s.length;){let j=i+1;while(j<s.length&&s[j].v===s[i].v)j++;for(let k=i;k<j;k++)r[s[k].i]=(i+j-1)/2/Math.max(1,s.length-1)-.5;i=j;}return r;
}
export class Ridge4{
 private n=0;
 private xx=Array.from({length:4},()=>Array<number>(4).fill(0));
 private xy=Array<number>(4).fill(0);
 cohorts=0;
 observe(x:number[][],y:number[]){
  if(x.length!==y.length||!x.length||y.some(v=>!Number.isFinite(v))||x.some(v=>v.length!==4||v.some(z=>!Number.isFinite(z))))throw Error("Invalid training cohort");
  const m=y.reduce((a,b)=>a+b,0)/y.length;
  const means=Array.from({length:4},(_,j)=>x.reduce((a,b)=>a+b[j],0)/x.length);
  for(let i=0;i<x.length;i++){const z=x[i].map((v,j)=>v-means[j]);for(let j=0;j<4;j++){this.xy[j]+=z[j]*(y[i]-m);for(let k=0;k<4;k++)this.xx[j][k]+=z[j]*z[k];}this.n++;}
  this.cohorts++;
 }
 coefficients(){
  if(!this.n)return null;
  const a=this.xx.map((r,i)=>[...r.map((v,j)=>v+(i===j?.01*this.n:0)),this.xy[i]]);
  for(let j=0;j<4;j++){
   let p=j;for(let k=j+1;k<4;k++)if(Math.abs(a[k][j])>Math.abs(a[p][j]))p=k;
   [a[j],a[p]]=[a[p],a[j]];const d=a[j][j];if(!Number.isFinite(d)||Math.abs(d)<1e-12)throw Error("Singular ridge");
   for(let k=j;k<=4;k++)a[j][k]/=d;
   for(let i=0;i<4;i++)if(i!==j){const m=a[i][j];for(let k=j;k<=4;k++)a[i][k]-=m*a[j][k];}
  }
  return a.map(r=>r[4]);
 }
}
export const dot=(a:number[],b:number[])=>a.reduce((s,v,i)=>s+v*b[i],0);
