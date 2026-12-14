/** Paired prospective technical controls. Identical timing, fees, starting capital and bars. */
export type PairedEvent={at:string;signal:"buy"|"sell"|"hold";action:"buy"|"sell"|"hold"|"flat";exposure:number;cost:number};
export type ReplayBar={t:string;o:number;c:number};
export function replayPaired(events:PairedEvent[],bars:ReplayBar[],initial=10000,feeRate=.001){
 const queue=[...events].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
 const ordered=[...bars].sort((a,b)=>Date.parse(a.t)-Date.parse(b.t));
 const make=()=>({cash:initial,shares:0,target:0,dirty:false,trades:0});
 const rule=make(),ai=make();let next=0,eligible=0;
 const set=(book:ReturnType<typeof make>,action:PairedEvent["action"],exposure:number)=>{
  const target=action==="buy"?exposure:action==="sell"||action==="flat"?0:book.target;
  if(target!==book.target){book.target=target;book.dirty=true;}
 };
 const fill=(book:ReturnType<typeof make>,price:number)=>{
  if(!book.dirty)return;
  const value=book.cash+book.shares*price;
  const desired=Math.max(0,book.target*value/(price*(1+feeRate)));
  const delta=desired-book.shares;
  if(Math.abs(delta)>1e-8){book.cash-=delta*price+Math.abs(delta)*price*feeRate;book.shares=desired;book.trades++;}
  book.dirty=false;
 };
 for(const b of ordered){
  const t=Date.parse(b.t);if(!Number.isFinite(t)||!(b.o>0&&b.c>0))throw Error("Invalid shadow price");
  while(next<queue.length&&Date.parse(queue[next].at)<=t){
   const e=queue[next++];
   if(!(e.exposure>=0&&e.exposure<=1)||!Number.isFinite(Date.parse(e.at)))throw Error("Invalid paired decision");
   set(rule,e.signal,e.exposure);set(ai,e.action,e.exposure);eligible++;
  }
  fill(rule,b.o);fill(ai,b.o);
 }
 const last=ordered.at(-1);
 if(!last||!eligible)return {pairedEvents:eligible,ruleReturnPct:null,aiReturnPct:null,incrementPct:null,netIncrementPct:null,ruleTrades:0,aiTrades:0};
 const rv=rule.cash+rule.shares*last.c,av=ai.cash+ai.shares*last.c;
 const cost=queue.slice(0,next).reduce((s,e)=>s+e.cost,0);
 return {pairedEvents:eligible,ruleReturnPct:100*(rv/initial-1),aiReturnPct:100*(av/initial-1),incrementPct:100*(av-rv)/initial,netIncrementPct:100*(av-rv-cost)/initial,ruleTrades:rule.trades,aiTrades:ai.trades,pairedCostUsd:cost};
}
