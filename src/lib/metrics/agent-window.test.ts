import {describe,it,expect} from "vitest";
import {openingSeries,benchmarkWindow} from "./agent-window";
import {summarize} from "./performance";
describe("agent inception comparison",()=>{
 it("includes the first trading session rather than first recorded close",()=>{
  const points=openingSeries([{date:"2026-12-11",value:10100}],"2026-12-11",10000,"2026-12-10");
  const bm=benchmarkWindow([{date:"2026-12-11",value:10300}],["2026-12-11"],"2026-12-11","2026-12-10",100,101);
  const m=summarize(points,bm);expect(m.cumulativeReturn).toBeCloseTo(.01);expect(m.benchmarkCumulativeReturn).toBeCloseTo(.01);expect(m.excessReturn).toBeCloseTo(0);
 });
 it("refuses to infer missing dates or opening price",()=>{expect(benchmarkWindow([{date:"2026-12-11",value:100}],["2026-12-11","2026-12-14"],"2026-12-11","2026-12-10",100,100)).toEqual([]);expect(benchmarkWindow([],["2026-12-11"],"2026-12-11","2026-12-10",100,100)).toEqual([])});
});