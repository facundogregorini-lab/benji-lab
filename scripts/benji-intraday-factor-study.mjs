// Frozen research diagnostic. No network, orders, or model calls.
export function factorStudy(d){
 const syms=["SPY","QQQ","IWM","GLD","TLT"],mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
 if(d.sessions.length!==107||d.sessions[0].date!=="2026-06-01"||d.sessions.at(-1).date!=="2026-10-30"||syms.some(s=>d.panel[s]?.length!==107))throw Error("Frozen exploratory archive only");
 const groups=[];
 for(let day=0;day<107;day++){
  const len=d.panel.SPY[day].length;
  for(let i=3;i+7<len;i+=4){
   const entry=i+3,exit=entry+4;
   const rows=syms.map(s=>{
    const a=d.panel[s][day],w=a.slice(i-3,i+1),prior=a.slice(0,i-3),ret=w.map(b=>b.c/b.o-1),m=w.at(-1).c/w[0].o-1;
    return {symbol:s,features:[m,ret.at(-1),Math.sqrt(mean(ret.map(x=>x*x))),mean(w.map(b=>(b.h-b.l)/b.o)),Math.log(mean(w.map(b=>b.v))/(prior.length?mean(prior.map(b=>b.v)):mean(w.map(b=>b.v)))),(w.at(-1).c-w.at(-1).l)/Math.max(1e-8,w.at(-1).h-w.at(-1).l)],label:a[exit].o/a[entry].o-1};
   });
   if(rows.some(x=>[...x.features,x.label].some(v=>!Number.isFinite(v))))throw Error("Nonfinite factor");
   groups.push({day,rows});
  }
 }
 const train=groups.filter(g=>g.day<70).flatMap(g=>g.rows),test=groups.filter(g=>g.day>=70);
 function ridge(cols){
  const mu=cols.map(c=>mean(train.map(r=>r.features[c]))),sd=cols.map((c,i)=>Math.sqrt(mean(train.map(r=>(r.features[c]-mu[i])**2)))||1),ym=mean(train.map(r=>r.label));
  const x=r=>cols.map((c,i)=>(r.features[c]-mu[i])/sd[i]),n=cols.length,mat=Array.from({length:n},()=>Array(n+1).fill(0));
  for(const r of train){const a=x(r);for(let j=0;j<n;j++){for(let k=0;k<n;k++)mat[j][k]+=a[j]*a[k];mat[j][n]+=a[j]*(r.label-ym);}}
  for(let j=0;j<n;j++)mat[j][j]+=10;
  for(let j=0;j<n;j++){let p=j;for(let k=j+1;k<n;k++)if(Math.abs(mat[k][j])>Math.abs(mat[p][j]))p=k;[mat[j],mat[p]]=[mat[p],mat[j]];const div=mat[j][j];for(let k=j;k<=n;k++)mat[j][k]/=div;for(let i=0;i<n;i++){if(i===j)continue;const z=mat[i][j];for(let k=j;k<=n;k++)mat[i][k]-=z*mat[j][k];}}
  const coeff=mat.map(row=>row[n]);return r=>ym+x(r).reduce((a,v,i)=>a+v*coeff[i],0);
 }
 const models={momentum:r=>r.features[0],ridgeMomentum:ridge([0]),ridgeMultiFactor:ridge([0,1,2,3,4,5]),fixedControl:r=>-syms.indexOf(r.symbol)};
 const metrics={};
 for(const [name,predict] of Object.entries(models)){
  const ic=[],daily={0:Array(37).fill(1),10:Array(37).fill(1),25:Array(37).fill(1)};let grossSum=0,wins=0;
  for(const g of test){
   const score=g.rows.map(r=>({...r,pred:predict(r)})).sort((a,b)=>b.pred-a.pred||a.symbol.localeCompare(b.symbol)),actual=[...score].sort((a,b)=>b.label-a.label||a.symbol.localeCompare(b.symbol));
   const rank=(a,key,s)=>{const at=a.findIndex(r=>r.symbol===s),v=a[at][key],inds=a.map((r,i)=>r[key]===v?i:-1).filter(i=>i>=0);return mean(inds);};
   const rr=score.map(r=>rank(score,"pred",r.symbol)),yy=score.map(r=>rank(actual,"label",r.symbol)),rm=mean(rr),ym=mean(yy),den=Math.sqrt(rr.reduce((s,x,i)=>s+(x-rm)**2,0)*yy.reduce((s,x,i)=>s+(x-ym)**2,0));
   if(den>0)ic.push(rr.reduce((s,x,i)=>s+(x-rm)*(yy[i]-ym),0)/den);
   const l=score[0],sh=score.at(-1),gross=.5*(l.label-sh.label);grossSum+=gross;if(gross>0)wins++;
   for(const b of [0,10,25]){const fee=b/10000*(2+.5*(l.label+sh.label));daily[b][g.day-70]*=1+gross-fee;}
  }
  const stats=arr=>{let nav=1,peak=1,dd=0;for(const f of arr){nav*=f;peak=Math.max(peak,nav);dd=Math.max(dd,1-nav/peak);}return {returnPct:100*(nav-1),drawdownPct:100*dd};};
  metrics[name]={meanRankIC:ic.length?mean(ic):null,rankICSamples:ic.length,grossBpsPerPair:10000*grossSum/test.length,positiveGrossPairs:wins/test.length,cost0:stats(daily[0]),cost10:stats(daily[10]),cost25:stats(daily[25])};
 }
 return {protocol:"benji-intraday-factor-ridge-v1",datasetHash:d.hash,trainSessions:70,validationSessions:37,trainRows:train.length,validationPairs:test.length,features:["hour momentum","last 15m momentum","intrahour volatility","mean candle range","relative volume","close location"],metrics,classification:"exploratory",aiCostUsd:0,promotionAllowed:false,limitations:["Same observed validation window as John; no independent confirmation.","Cross-sectional rank strategy uses different construction than John, compare only within this table.","Fixed ETF universe, no borrow verification, hypothetical fills with 16-minute lag, daily closing drawdown.","No LLM-generated factor or academic reproduction."]};
}
