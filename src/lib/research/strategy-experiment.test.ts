import {describe,it,expect} from "vitest";
import {runStrategyExperiment,runExperimentBatch,type ResearchBar,type ExperimentSpec} from "./strategy-experiment";
const bars:ResearchBar[]=Array.from({length:90},(_,i)=>({date:new Date(Date.UTC(2020,0,i+1)).toISOString().slice(0,10),open:100+i,close:100+i}));
const spec:ExperimentSpec={strategy:{kind:"trend",lookback:5},start:bars[10].date,end:bars[70].date,costBps:10};
describe("offline strategy experiments",()=>{
 it("is reproducible and fills only after signal dates",()=>{
  const a=runStrategyExperiment(bars,spec),b=runStrategyExperiment(bars,spec);
  expect(a).toEqual(b);expect(a.fills.length).toBeGreaterThan(0);
  expect(a.fills.every(f=>f.date>f.signalDate)).toBe(true);
  expect(a.promotionAllowed).toBe(false);
 });
 it("ignores data strictly after the frozen evaluation end",()=>{
  expect(runStrategyExperiment(bars,spec)).toEqual(runStrategyExperiment(bars.map((b,i)=>i>70?{...b,close:1}:b),spec));
 });
 it("does not use the execution day's closing price to generate its own order",()=>{
  const a=runStrategyExperiment(bars,spec);
  const b=runStrategyExperiment(bars.map((r,i)=>i===10?{...r,close:1}:r),spec);
  expect(a.fills[0]).toEqual(b.fills[0]);
 });
 it("includes execution costs",()=>{
  const s:ExperimentSpec={...spec,strategy:{kind:"buy_hold"}};
  expect(runStrategyExperiment(bars,{...s,costBps:25}).returnPct).toBeLessThan(runStrategyExperiment(bars,{...s,costBps:0}).returnPct);
 });
 it("fails closed on invalid, insufficient or duplicate inputs",()=>{
  expect(()=>runStrategyExperiment(bars,{...spec,strategy:{kind:"trend",lookback:0}})).toThrow();
  expect(()=>runStrategyExperiment([...bars].reverse(),spec)).toThrow();
  expect(()=>runStrategyExperiment(bars.slice(0,20),spec)).toThrow();
  expect(()=>runExperimentBatch(bars,[spec,spec])).toThrow();
 });
 it("normalizes key order for experiment identity",()=>{
  const reordered:ExperimentSpec={costBps:10,end:spec.end,start:spec.start,strategy:{lookback:5,kind:"trend"}};
  expect(runStrategyExperiment(bars,reordered).experimentId).toBe(runStrategyExperiment(bars,spec).experimentId);
 });
});
