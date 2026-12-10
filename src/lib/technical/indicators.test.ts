import {describe,it,expect} from "vitest";
import {indicators,technicalSignal,validBars,backtest,type Bar} from "./indicators";
const bars=(n:number):Bar[]=>Array.from({length:n},(_,i)=>{const c=100+i*.1;return {t:new Date(Date.UTC(2021,0,1+i)).toISOString(),o:c,h:c+.2,l:c-.2,c,v:1000};});
describe("John deterministic research",()=>{
 it("requires a full warmup",()=>expect(()=>indicators(bars(199))).toThrow());
 it("rejects invalid bars",()=>expect(()=>validBars([{...bars(1)[0],l:0}])).toThrow());
 it("excludes current candle from Donchian resistance",()=>{const b=bars(260);b[b.length-1]={...b.at(-1)!,o:130,h:132,l:129,c:131,v:3000};const f=indicators(b);expect(f.resistance20).toBeCloseTo(Math.max(...b.slice(-21,-1).map(v=>v.h)));expect(f.breakout).toBe(true);expect(technicalSignal(f,f)).toBe("buy");});
 it("produces bounded RSI and ordered Fibonacci levels",()=>{const f=indicators(bars(260));expect(f.rsi14).toBe(100);expect(f.fibonacci.levels.every(l=>l.price>=f.fibonacci.low&&l.price<=f.fibonacci.high)).toBe(true);});
 it("does not fill a signal at the prior close",()=>{const b=bars(300);const start=b[220].t.slice(0,10);b[220]={...b[220],o:130,c:132,h:133,l:129};const r=backtest(b,start,10);expect(r.points[0].spy).toBeCloseTo(10000*132/(130*1.001));expect(r.metrics.spy.transactions).toBe(1);expect(r.metrics.spy.maxDrawdownPct).toBeGreaterThanOrEqual(0);});
});
