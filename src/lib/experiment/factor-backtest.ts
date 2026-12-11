import source from "./training-data/sp500-2026.json";
import {scoreUniverse,type ScreenInput} from "../intelligence/screen";
export function historicalMembers(date:string){
 if(date<source.coverageStart||date>source.coverageEnd)throw Error("Historical membership not validated for "+date);
 const members=new Set(source.base);
 for(const e of source.events){if(e.date>date)break;for(const s of e.remove){if(!members.delete(s))throw Error("Invalid membership removal");}for(const s of e.add){if(members.has(s))throw Error("Invalid membership addition");members.add(s);}}
 return [...members].sort();
}
export type FactorBar={symbol:string;date:string;open:number;close:number;volume:number|null};
export type FactorCandidate=ScreenInput&{issuer:string;asOf:string;latestFiled:string};
export type FactorFrame={signalDate:string;tradeDate:string;members:string[];candidates:FactorCandidate[]};
export type MergerSettlement={date:string;symbol:string;lastDate:string;successor:string;sharesPerShare:number;cashPerShare:number;rightsPerShare:number;rightsFirstTrade:number;rawLastClose:number;rawSuccessorOpen:number;source:string;rightsSource:string};
const mean=(a:number[])=>a.reduce((s,x)=>s+x,0)/a.length;
export function factorBacktest(frames:FactorFrame[],bars:FactorBar[],dates:string[],kind:"fundamental"|"hybrid",costBps=10,minCoverage=.8,settlements:MergerSettlement[]=[]){
 if(!Number.isFinite(costBps)||costBps<0||costBps>100||!Number.isFinite(minCoverage)||minCoverage<=0||minCoverage>1)throw Error("Invalid parameters");
 if(frames.length<3||dates.length<60||dates.some((d,i)=>i>0&&d<=dates[i-1]))throw Error("Insufficient evaluation history");
 const indexed=new Map(bars.map(b=>[b.symbol+"|"+b.date,b]));
 const get=(s:string,d:string)=>{const b=indexed.get(s+"|"+d);if(!b||!Number.isFinite(b.open)||!Number.isFinite(b.close)||b.open<=0||b.close<=0)throw Error("Missing valid mark for held asset "+s+" "+d);return b;};
 const byDay=new Map<string,FactorFrame>();
 for(const f of frames){
  if(byDay.has(f.tradeDate)||f.signalDate>=f.tradeDate||!dates.includes(f.tradeDate)||!f.members.length)throw Error("Invalid frame dates");
  const members=new Set(f.members),seen=new Set<string>();
  for(const c of f.candidates){if(c.asOf!==f.signalDate||c.latestFiled>f.signalDate||!members.has(c.symbol)||seen.has(c.symbol)||!c.price||c.price.lastDate>f.signalDate)throw Error("Point-in-time input violation "+c.symbol);seen.add(c.symbol);}
  byDay.set(f.tradeDate,f);
 }
 if(!byDay.has(dates[0]))throw Error("First evaluation session needs a frame");
 const fee=costBps/10000;let cash=10000,trades=0,peak=10000,mdd=0,last=10000,spyPeak=10000,spyMdd=0,spyLast=10000,spyQty=0;
 const holdings=new Map<string,number>(),rets:number[]=[],spyRets:number[]=[];
 const settlementAudit:{symbol:string;date:string;shares:number;cash:number;successorUnits:number;rightsProceeds:number;source:string;rightsSource:string}[]=[];
 for(const a of settlements){if(!dates.includes(a.date)||a.lastDate>=a.date||!a.source||!a.rightsSource||![a.sharesPerShare,a.cashPerShare,a.rightsPerShare,a.rightsFirstTrade,a.rawLastClose,a.rawSuccessorOpen].every(x=>Number.isFinite(x)&&x>=0)||a.rawLastClose<=0||a.rawSuccessorOpen<=0||a.symbol===a.successor)throw Error("Invalid corporate action "+a.symbol);}

 const points:{date:string;strategy:number;spy:number}[]=[],rebalances:{date:string;signalDate:string;coverage:number;eligible:number;members:number;selected:string[]}[]=[];
 for(const date of dates){
  // Corporate settlement is not a trading signal. Exchange actual shares for
  // mandatory cash and stock; dispose of a non-common-equity right at its
  // first reported trade, with ordinary transaction cost.
  for(const a of settlements.filter(x=>x.date===date)){
   const q=holdings.get(a.symbol);if(!q)continue;
   const actual=q*get(a.symbol,a.lastDate).close/a.rawLastClose;
   const successorUnits=actual*a.sharesPerShare*a.rawSuccessorOpen/get(a.successor,date).open;
   const mergerCash=actual*a.cashPerShare,rightsProceeds=actual*a.rightsPerShare*a.rightsFirstTrade*(1-fee);
   cash+=mergerCash+rightsProceeds;holdings.delete(a.symbol);
   holdings.set(a.successor,(holdings.get(a.successor)??0)+successorUnits);
   if(a.rightsPerShare>0)trades++;
   settlementAudit.push({symbol:a.symbol,date,shares:actual,cash:mergerCash,successorUnits,rightsProceeds,source:a.source,rightsSource:a.rightsSource});
  }
  const f=byDay.get(date);
  if(f){
   const scored=scoreUniverse([...f.candidates].sort((a,b)=>a.symbol.localeCompare(b.symbol))).filter(r=>r.scores.value!=null&&r.scores.quality!=null&&r.scores.growth!=null&&(kind==="fundamental"||(r.scores.momentum!=null&&r.scores.risk!=null)));
   const coverage=scored.length/f.members.length;
   if(coverage<minCoverage)throw Error("Insufficient point-in-time coverage "+f.signalDate+": "+scored.length+"/"+f.members.length);
   const ids=new Map(f.candidates.map(c=>[c.symbol,c.issuer]));
   const score=(r:(typeof scored)[number])=>kind==="fundamental"?mean([r.scores.value!,r.scores.quality!,r.scores.growth!]):.7*mean([r.scores.value!,r.scores.quality!,r.scores.growth!])+.3*mean([r.scores.momentum!,r.scores.risk!]);
   const selected:string[]=[],issuers=new Set<string>();
   for(const r of scored.sort((a,b)=>score(b)-score(a)||a.symbol.localeCompare(b.symbol))){const id=ids.get(r.symbol)!;if(issuers.has(id))continue;issuers.add(id);selected.push(r.symbol);if(selected.length===10)break;}
   if(selected.length!==10)throw Error("Insufficient distinct issuers");
   // Mark holdings at the next session open, rebalance equal weights with a 1% cash reserve.
   let nav=cash;for(const [s,q] of holdings)nav+=q*get(s,date).open;
   const target=new Map(selected.map(s=>[s,nav*.99/selected.length/get(s,date).open]));
   for(const [s,q] of [...holdings]){const delta=q-(target.get(s)??0);if(delta>1e-9){cash+=delta*get(s,date).open*(1-fee);trades++;const remaining=q-delta;if(remaining<1e-9)holdings.delete(s);else holdings.set(s,remaining);}}
   for(const [s,q] of target){const delta=q-(holdings.get(s)??0);if(delta>1e-9){const cost=delta*get(s,date).open*(1+fee);if(cost>cash+1e-6)throw Error("Insufficient rebalance cash");cash-=cost;holdings.set(s,q);trades++;}}
   rebalances.push({date,signalDate:f.signalDate,coverage,eligible:scored.length,members:f.members.length,selected});
  }
  const spy=get("SPY",date);if(!spyQty)spyQty=10000/(spy.open*(1+fee));
  const spyValue=spyQty*spy.close;let nav=cash;for(const [s,q] of holdings)nav+=q*get(s,date).close;
  peak=Math.max(peak,nav);mdd=Math.max(mdd,1-nav/peak);spyPeak=Math.max(spyPeak,spyValue);spyMdd=Math.max(spyMdd,1-spyValue/spyPeak);
  rets.push(nav/last-1);spyRets.push(spyValue/spyLast-1);last=nav;spyLast=spyValue;points.push({date,strategy:nav,spy:spyValue});
 }
 const metric=(value:number,drawdown:number,returns:number[],transactions:number)=>{const avg=mean(returns),sd=Math.sqrt(mean(returns.map(r=>(r-avg)**2)));return {returnPct:(value/10000-1)*100,maxDrawdownPct:drawdown*100,sharpe:sd?avg/sd*Math.sqrt(252):null,transactions};};
 return {methodology:kind==="fundamental"?"buffy-pit-factor-proxy-v1":"cliff-pit-factor-proxy-v1",start:dates[0],end:dates.at(-1)!,sessions:dates.length,costBps,metrics:{strategy:metric(last,mdd,rets,trades),spy:metric(spyLast,spyMdd,spyRets,1)},points,rebalances,settlementAudit,minCoverage:Math.min(...rebalances.map(r=>r.coverage)),source:"SEC EDGAR filed-date XBRL + Alpaca adjusted/raw prices + pinned historical membership",limitations:["Exploratory fixed-rule proxy, not the live LLM agent or a validated holdout.","Monthly equal-weight top 10, 1% cash buffer, 10 bps each side. No shorting or leverage.","Fundamental uses value, quality and growth; hybrid uses 70% fundamental and 30% 3-month momentum / inverse volatility.","Historical membership reconstructed by community source; current ticker-to-CIK mapping may omit delisted or renamed issuers. Coverage floor enforced; no missing held prices silently replaced.","Adjusted OHLC for returns, raw prior close for valuation; no bid/ask or market impact. No alpha claim.","Documented mandatory merger settlements only: convert adjusted units to actual shares and apply real cash/stock terms. Non-equity rights liquidated at first reported trade, hypothetical fill with costs; no assumed $9 contingent payoff."]};
}
