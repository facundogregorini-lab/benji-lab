/** Prospective shadow research only: no orders, no writes, no model calls. */
export type Direction="buy"|"sell"|"hold"|"flat";
export type DirectionalEvent={at:string;session:string;action:Direction;exposure:number};
export type DirectionalBar={t:string;session:string;lastInSession:boolean;o:number;c:number};
export type DirectionalMode="daily"|"intraday";
const INITIAL=10000,FEE=.001;
const mean=(xs:number[])=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
export function directionalStudy(events:DirectionalEvent[],input:DirectionalBar[],mode:DirectionalMode){
 const bars=[...input].sort((a,b)=>Date.parse(a.t)-Date.parse(b.t));
 const queue=[...events].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
 const cap=mode==="daily"?.2:.1;
 for(const [i,b] of bars.entries())if(!Number.isFinite(Date.parse(b.t))||!Number.isFinite(b.o)||!Number.isFinite(b.c)||b.o<=0||b.c<=0||(i>0&&b.t===bars[i-1].t))throw Error("Invalid directional price");
 for(const e of queue)if(!Number.isFinite(Date.parse(e.at))||!Number.isFinite(e.exposure)||e.exposure<0||e.exposure>1||!["buy","sell","hold","flat"].includes(e.action))throw Error("Invalid directional event");
 const make=()=>({cash:INITIAL,shares:0,target:0,trades:0,peak:INITIAL,drawdown:0,nav:INITIAL,turnover:0});
 const longOnly=make(),longShort=make();
 const fill=(book:ReturnType<typeof make>,target:number,price:number)=>{
  const nav=book.cash+book.shares*price;
  if(nav<=0)throw Error("Nonpositive shadow equity");
  const side=Math.sign(target*nav/price-book.shares);
  // Solve for target weight after proportional transaction costs, including short covers.
  const desired=target*(nav+FEE*side*book.shares*price)/(price*(1+target*FEE*side));
  const delta=desired-book.shares;
  if(Math.abs(delta)>1e-8){book.cash-=delta*price+Math.abs(delta)*price*FEE;book.shares=desired;book.trades++;book.turnover+=Math.abs(delta)*price;}
  book.target=target;
 };
 const mark=(book:ReturnType<typeof make>,price:number)=>{
  book.nav=book.cash+book.shares*price;book.peak=Math.max(book.peak,book.nav);
  book.drawdown=Math.max(book.drawdown,1-book.nav/book.peak);
 };
 let next=0,eligible=0,expired=0,first=-1;
 const horizonSpecs=mode==="daily"?[1,5]:[1,4,16];
 const horizonStats=horizonSpecs.map(n=>({n,gross:[] as number[],net:[] as number[],long:[] as number[],short:[] as number[],pending:0,expired:0}));
 const sessionEnds=bars.map((b,i)=>b.lastInSession?i:-1).filter(i=>i>=0);
 for(const e of queue){
  if(e.action==="hold"||e.action==="flat")continue;
  const i=bars.findIndex(b=>Date.parse(b.t)>Date.parse(e.at));
  for(const h of horizonStats){
   if(i<0){h.pending++;continue;}
   if(mode==="intraday"&&bars[i].session!==e.session){h.expired++;continue;}
   const end=mode==="daily"?sessionEnds.filter(j=>j>=i)[h.n-1]:i+h.n-1;
   if(end===undefined||end>=bars.length){h.pending++;continue;}
   if(mode==="intraday"&&(bars[end].session!==bars[i].session||Date.parse(bars[end].t)-Date.parse(bars[i].t)!==(h.n-1)*15*60000)){h.expired++;continue;}
   const entry=bars[i].o,exit=bars[end].c,sign=e.action==="buy"?1:-1;
   const gross=sign*(exit/entry-1),net=gross-FEE*(1+exit/entry);
   h.gross.push(gross);h.net.push(net);(sign===1?h.long:h.short).push(net);
  }
 }
 for(const [i,b] of bars.entries()){
  const t=Date.parse(b.t);
  let pending:DirectionalEvent|undefined;
  while(next<queue.length&&Date.parse(queue[next].at)<t){
   const e=queue[next++];
   if(mode==="intraday"&&e.session!==b.session){expired++;continue;}
   eligible++;
   if(first<0)first=i;
   if(e.action!=="hold")pending=e;
  }
  if(pending){
   const weight=Math.min(cap,pending.exposure),sign=pending.action==="buy"?1:pending.action==="sell"?-1:0;
   const lo=sign===1?weight:0,ls=sign*weight;
   if(longOnly.target!==lo)fill(longOnly,lo,b.o);
   if(longShort.target!==ls)fill(longShort,ls,b.o);
  }
  if(mode==="intraday"&&b.lastInSession){if(longOnly.shares!==0)fill(longOnly,0,b.c);if(longShort.shares!==0)fill(longShort,0,b.c);}
  mark(longOnly,b.c);mark(longShort,b.c);
 }
 const metrics=(book:ReturnType<typeof make>)=>({returnPct:eligible?100*(book.nav/INITIAL-1):null,maxDrawdownPct:eligible?100*book.drawdown:null,transactions:book.trades,turnoverUsd:book.turnover,endingShares:book.shares});
 const horizons=horizonStats.map(h=>({horizon:mode==="daily"?h.n+" sessions":h.n*15+" minutes",samples:h.net.length,pending:h.pending,expired:h.expired,hitRatePct:h.gross.length?100*h.gross.filter(x=>x>0).length/h.gross.length:null,netHitRatePct:h.net.length?100*h.net.filter(x=>x>0).length/h.net.length:null,meanNetReturnPct:h.net.length?100*mean(h.net)!:null,longSamples:h.long.length,shortSamples:h.short.length,meanLongNetPct:h.long.length?100*mean(h.long)!:null,meanShortNetPct:h.short.length?100*mean(h.short)!:null}));
 return {protocol:"john-directional-shadow-v1",mode,initialUsd:INITIAL,targetCapPct:100*cap,feeBpsPerSide:FEE*10000,eligibleEvents:eligible,expiredEvents:expired,pendingEvents:queue.length-next,holdEvents:queue.filter(e=>e.action==="hold").length,longOnly:metrics(longOnly),longShort:metrics(longShort),cashReturnPct:eligible?0:null,passiveSpyPriceReturnPct:first>=0?100*(bars.at(-1)!.c/bars[first].o-1):null,horizons,limitations:"Descriptive shadow portfolios and overlapping signal returns, not actual fills or significance. SPY only, raw prices, target exposure cap at entry, no broker orders, borrow fees, dividends, spread, or cash yield. Intraday closes at scheduled regular-session close; close execution is a simulation assumption. Pre-v2 SELL mapped to short counterfactually; v2 SELL is a prospective short target. FLAT closes exposure, not a directional prediction."};
}
