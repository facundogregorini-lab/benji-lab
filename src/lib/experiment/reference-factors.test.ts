import {describe,it,expect} from "vitest";
import {referenceFactorStudy} from "./reference-factors";
describe("reference factor study",()=>{
 it("uses only prior prices and ranks before observing returns",()=>{
 const dates=Array.from({length:254},(_,i)=>new Date(Date.UTC(2020,0,1+i)).toISOString().slice(0,10)),symbols=Array.from({length:100},(_,i)=>"S"+String(i).padStart(3,"0"));
 const spy=dates.map(date=>({symbol:"SPY",date,open:100,close:100,volume:100}));
 const bars=symbols.flatMap((symbol,j)=>dates.map((date,i)=>({symbol,date,open:100+i*(j+1)/100,close:i>=252?100*(1+j/1000):100+i*(j+1)/100,volume:100})));
 const r=referenceFactorStudy(bars,spy,()=>symbols,dates[252],dates[253]);
 expect(r.sessions).toBe(2);expect(r.observations).toBe(200);expect(r.factors).toHaveLength(4);expect(r.minCoverage).toBe(1);
 const changed=bars.map(b=>b.date===dates[252]?{...b,close:b.close*2}:b);
 const q=referenceFactorStudy(changed,spy,()=>symbols,dates[252],dates[253]);
 expect(q.daily[0].signals[0].rankIC).toBeCloseTo(r.daily[0].signals[0].rankIC!);
 expect(()=>referenceFactorStudy(bars.filter(b=>b.date!==dates[252]),spy,()=>symbols,dates[252],dates[253])).toThrow();
 });
 it("uses disjoint complete holding windows and does not invent missing held outcomes",()=>{
 const dates=Array.from({length:273},(_,i)=>new Date(Date.UTC(2020,0,1+i)).toISOString().slice(0,10)),symbols=Array.from({length:100},(_,i)=>"S"+String(i).padStart(3,"0"));
 const spy=dates.map(date=>({symbol:"SPY",date,open:100,close:100,volume:100}));
 const bars=symbols.flatMap((symbol,j)=>dates.map((date,i)=>({symbol,date,open:100+i*(j+1)/100,close:100+i*(j+1)/100,volume:100})));
 const r=referenceFactorStudy(bars,spy,()=>symbols,dates[252],dates[272],.8,5);
 expect(r.daily.map(d=>d.date)).toEqual([dates[252],dates[257],dates[262],dates[267]]);expect(r.end).toBe(dates[271]);expect(r.unusedTailSessions).toBe(1);
 const m=referenceFactorStudy(bars,spy,()=>symbols,dates[252],dates[272],.8,20);expect(m.sessions).toBe(1);expect(m.end).toBe(dates[271]);
 expect(()=>referenceFactorStudy(bars.filter(b=>b.date!==dates[254]),spy,()=>symbols,dates[252],dates[272],.8,5)).toThrow("Missing outcome coverage");
 });
});
