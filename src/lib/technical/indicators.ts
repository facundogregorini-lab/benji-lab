/** John v1: deterministic, causal technical features. No model calls or execution. */
export type Bar={t:string;o:number;h:number;l:number;c:number;v:number};
export type Frequency="daily"|"hourly"|"15min";
const mean=(a:number[])=>a.reduce((s,x)=>s+x,0)/a.length;
const tail=(a:number[],n:number)=>a.slice(-n);
const sma=(a:number[],n:number)=>a.length>=n?mean(tail(a,n)):null;
const ema=(a:number[],n:number)=>{const out:number[]=[];let x=a[0];for(const v of a){x=v*2/(n+1)+x*(n-1)/(n+1);out.push(x)}return out;};
const change=(a:number[],n:number)=>a.length>n?a.at(-1)!/a[a.length-n-1]-1:null;
export function validBars(bars:Bar[]):Bar[]{
 const unique=new Map<string,Bar>();
 for(const b of bars){if(!Number.isFinite(Date.parse(b.t))||![b.o,b.h,b.l,b.c,b.v].every(Number.isFinite)||b.l<=0||b.h<Math.max(b.o,b.c,b.l)||b.l>Math.min(b.o,b.c)||b.v<0)throw Error("Vela inválida");unique.set(b.t,b);}
 return [...unique.values()].sort((a,b)=>Date.parse(a.t)-Date.parse(b.t));
}
export function indicators(input:Bar[]){
 const b=validBars(input);if(b.length<200)throw Error("Se requieren 200 velas cerradas");
 const c=b.map(x=>x.c),last=b.at(-1)!,prev=b.slice(-21,-1),hi=Math.max(...prev.map(x=>x.h)),lo=Math.min(...prev.map(x=>x.l));
 const tr=b.slice(1).map((x,i)=>Math.max(x.h-x.l,Math.abs(x.h-b[i].c),Math.abs(x.l-b[i].c)));
 const atr=mean(tail(tr,14));
 const deltas=c.slice(1).map((x,i)=>x-c[i]);let gain=mean(deltas.slice(0,14).map(x=>Math.max(0,x))),loss=mean(deltas.slice(0,14).map(x=>Math.max(0,-x)));
 for(const x of deltas.slice(14)){gain=(gain*13+Math.max(0,x))/14;loss=(loss*13+Math.max(0,-x))/14;}
 const rsi=loss===0?gain===0?50:100:100-100/(1+gain/loss);
 const fast=ema(c,12),slow=ema(c,26),macd=fast.map((x,i)=>x-slow[i]),sig=ema(macd,9).at(-1)!;
 const recent=b.slice(-60,-1),top=Math.max(...recent.map(x=>x.h)),bottom=Math.min(...recent.map(x=>x.l));
 const y=tail(c,20),xavg=9.5,yavg=mean(y),slope=y.reduce((s,v,i)=>s+(i-xavg)*(v-yavg),0)/665;
 const residual=y.map((v,i)=>v-(yavg+slope*(i-xavg)));const width=2*Math.sqrt(mean(residual.map(v=>v*v))),center=yavg+slope*xavg;
 const obv=b.slice(1).reduce((s,v,i)=>s+Math.sign(v.c-b[i].c)*v.v,0);
 const obv20=b.slice(-20).reduce((s,v,i)=>s+Math.sign(v.c-b[b.length-21+i].c)*v.v,0);
 return {price:last.c,sma20:sma(c,20)!,sma50:sma(c,50)!,sma200:sma(c,200)!,momentum20:change(c,20),momentum63:change(c,63),momentum126:change(c,126),momentum252:change(c,252),atr14:atr,atrPct:atr/last.c,rsi14:rsi,macd:macd.at(-1)!,macdSignal:sig,macdHistogram:macd.at(-1)!-sig,support20:lo,resistance20:hi,channel:{slope,center,upper:center+width,lower:center-width},fibonacci:{high:top,low:bottom,levels:[.236,.382,.5,.618,.786].map(r=>({ratio:r,price:top-(top-bottom)*r}))},obv,obv20,volumeRatio:last.v/Math.max(1,mean(prev.map(x=>x.v))),breakout:last.c>hi,breakdown:last.c<lo};
}
export type Features=ReturnType<typeof indicators>;
export function technicalSignal(f:Features,structural:Features):"buy"|"sell"|"hold"{
 if(structural.price<structural.sma200||f.breakdown||f.price<f.sma50)return "sell";
 if(structural.price>structural.sma200&&structural.sma50>structural.sma200&&f.breakout&&f.price>f.sma50&&f.volumeRatio>=1.2&&f.macdHistogram>0)return "buy";
 return "hold";
}
/** Fixed rule comparison; all targets execute at NEXT bar open, then mark close.
 * Adjusted OHLC (total-return proxy); cash yield zero; proportional cost per turnover.
 * Holdout is fixed, never tuned on this period. No retrospective LLM. */
export function backtest(raw:Bar[],start="2023-01-01",costBps=10){
 const bars=validBars(raw);const first=bars.findIndex(b=>b.t.slice(0,10)>=start);
 if(first<200||bars.length-first<20)throw Error("Historial insuficiente para warm-up y evaluación");
 if(!Number.isFinite(costBps)||costBps<0||costBps>100)throw Error("Costo inválido");
 type Book={cash:number;qty:number;peak:number;drawdown:number;trades:number;returns:number[];last:number};
 const create=():Book=>({cash:10000,qty:0,peak:10000,drawdown:0,trades:0,returns:[],last:10000});
 const books={technical:create(),sma200:create(),spy:create()};
 let techTarget=0;const points:{date:string;technical:number;sma200:number;spy:number}[]=[];
 for(let i=first;i<bars.length;i++){
  const b=bars[i],f=indicators(bars.slice(0,i)),signal=technicalSignal(f,f);
  if(signal==="buy")techTarget=1;if(signal==="sell")techTarget=0;
  const targets={technical:techTarget,sma200:f.price>f.sma200?1:0,spy:1};
  for(const key of ["technical","sma200","spy"] as const){
   const book=books[key],target=targets[key],fee=costBps/10000;
   if(target===1&&book.qty===0){book.qty=book.cash/(b.o*(1+fee));book.cash=0;book.trades++;}
   if(target===0&&book.qty>0){book.cash=book.qty*b.o*(1-fee);book.qty=0;book.trades++;}
   const value=book.cash+book.qty*b.c;book.peak=Math.max(book.peak,value);book.drawdown=Math.max(book.drawdown,1-value/book.peak);book.returns.push(value/book.last-1);book.last=value;
  }
  points.push({date:b.t.slice(0,10),technical:books.technical.last,sma200:books.sma200.last,spy:books.spy.last});
 }
 const metrics=Object.fromEntries(Object.entries(books).map(([k,b])=>{const avg=mean(b.returns),sd=Math.sqrt(mean(b.returns.map(v=>(v-avg)**2)));return [k,{returnPct:(b.last/10000-1)*100,maxDrawdownPct:b.drawdown*100,sharpe:sd>0?avg/sd*Math.sqrt(252):null,transactions:b.trades}];}));
 return {methodology:"john-v1.0",start:points[0].date,end:points.at(-1)!.date,costBps,metrics,points};
}
