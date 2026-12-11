import {describe,it,expect} from "vitest";
import {factorBacktest,historicalMembers,type FactorBar,type FactorFrame,type FactorCandidate} from "./factor-backtest";
const symbols=Array.from({length:12},(_,i)=>"TEST"+i);
function fixture(){
 const days=Array.from({length:65},(_,i)=>new Date(Date.UTC(2026,2,2+i)).toISOString().slice(0,10));
 const bars:FactorBar[]=days.flatMap((date,i)=>["SPY",...symbols].map((symbol,j)=>({symbol,date,open:100+i*(j+1)*.01,close:100.1+i*(j+1)*.01,volume:10000})));
 const frames:FactorFrame[]=[0,25,50].map(i=>{
  const signalDate=new Date(Date.parse(days[i])-86400000).toISOString().slice(0,10);
  const candidates:FactorCandidate[]=symbols.map((symbol,j)=>({symbol,issuer:"CIK"+j,asOf:signalDate,latestFiled:signalDate,sector:"test",price:{symbol,lastDate:signalDate,lastClose:100,r1m:.01,r3m:j*.01,r6m:null,r12m1m:j*.01,vol3m:.1+j*.01,distFrom52wHigh:0,avgDollarVolume20d:1000000,observations:100},fcfYield:.02+j*.001,earningsYield:.04+j*.001,operatingMargin:.1+j*.01,roe:.15+j*.01,debtToEquity:.5,revenueGrowthYoY:.02+j*.01}));
  return {signalDate,tradeDate:days[i],members:symbols,candidates};
 });return {days,bars,frames};
}
describe("research-only factor backtests",()=>{
 it("reconstructs validated historical membership and rejects unsupported dates",()=>{expect(historicalMembers("2026-01-01")).toHaveLength(503);expect(historicalMembers("2026-12-08")).toHaveLength(503);expect(()=>historicalMembers("2026-12-09")).toThrow(/not validated/);});
 it("runs both fixed portfolios with three rebalances",()=>{const f=fixture();for(const kind of ["fundamental","hybrid"] as const){const r=factorBacktest(f.frames,f.bars,f.days,kind);expect(r.sessions).toBe(65);expect(r.rebalances).toHaveLength(3);expect(r.rebalances[0].selected).toHaveLength(10);expect(r.metrics.spy.transactions).toBe(1);expect(Number.isFinite(r.metrics.strategy.returnPct)).toBe(true);}});
 it("rejects future filings and insufficient coverage",()=>{const f=fixture();f.frames[0].candidates[0].latestFiled=f.frames[0].tradeDate;expect(()=>factorBacktest(f.frames,f.bars,f.days,"fundamental")).toThrow(/Point-in-time/);const g=fixture();g.frames[0].candidates=g.frames[0].candidates.slice(0,5);expect(()=>factorBacktest(g.frames,g.bars,g.days,"hybrid")).toThrow(/coverage/);});
 it("fails closed on absent held asset marks",()=>{const f=fixture();const r=factorBacktest(f.frames,f.bars,f.days,"fundamental");const s=r.rebalances[0].selected[0];const b=f.bars.filter(x=>!(x.date===f.days[1]&&x.symbol===s));expect(()=>factorBacktest(f.frames,b,f.days,"fundamental")).toThrow(/Missing valid mark/);});
 it("settles a documented merger without fabricating a missing stock quote",()=>{const f=fixture();const original=factorBacktest(f.frames,f.bars,f.days,"fundamental");const symbol=original.rebalances[0].selected[0];const successor="SUCCESSOR";const last=f.bars.find(b=>b.symbol===symbol&&b.date===f.days[0])!;const bars=f.bars.filter(b=>!(b.symbol===symbol&&b.date>=f.days[1]));for(const date of f.days.slice(1))bars.push({symbol:successor,date,open:40,close:40,volume:1000});for(const frame of f.frames.slice(1))frame.candidates=frame.candidates.filter(c=>c.symbol!==symbol);const r=factorBacktest(f.frames,bars,f.days,"fundamental",10,.8,[{date:f.days[1],lastDate:f.days[0],symbol,successor,sharesPerShare:1,cashPerShare:50,rightsPerShare:1,rightsFirstTrade:2.3,rawLastClose:last.close,rawSuccessorOpen:50,source:"fixture merger notice",rightsSource:"fixture first trade"}]);expect(r.sessions).toBe(65);expect(r.settlementAudit).toHaveLength(1);const a=r.settlementAudit[0];expect(a.cash/a.shares).toBeCloseTo(50);expect(a.successorUnits/a.shares).toBeCloseTo(1.25);expect(a.rightsProceeds/a.shares).toBeCloseTo(2.3*.999);});
});
