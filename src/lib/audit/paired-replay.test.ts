import {describe,expect,it} from "vitest";
import {replayPaired} from "./paired-replay";
const bars=[{t:"2026-12-11T14:30:00Z",o:100,c:100},{t:"2026-12-11T14:45:00Z",o:110,c:120},{t:"2026-12-11T15:00:00Z",o:120,c:125}];
describe("paired prospective replay",()=>{
 it("uses the next available bar rather than a price preceding completion",()=>{
  const r=replayPaired([{at:"2026-12-11T14:31:00Z",signal:"buy",action:"hold",exposure:1,cost:.25}],bars);
  expect(r.ruleReturnPct).toBeCloseTo(100*(125/(110*1.001)-1));expect(r.aiReturnPct).toBe(0);expect(r.ruleTrades).toBe(1);expect(r.aiTrades).toBe(0);
 });
 it("does not invent a fill after the evaluation cutoff",()=>{
  const r=replayPaired([{at:"2026-12-11T15:01:00Z",signal:"buy",action:"buy",exposure:1,cost:.25}],bars);expect(r.ruleReturnPct).toBeNull();
 });
 it("matching decisions produce identical gross results and measurable AI cost",()=>{
  const r=replayPaired([{at:"2026-12-11T14:31:00Z",signal:"buy",action:"buy",exposure:1,cost:1}],bars);
  expect(r.incrementPct).toBeCloseTo(0);expect(r.netIncrementPct).toBeCloseTo(-.01);
 });
});