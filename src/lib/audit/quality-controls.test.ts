import {describe,expect,it} from "vitest";
import {alignedWindow,compareAudits,hasStructuredRisks,incrementalReview} from "./quality-controls";
describe("Benji evidence quality v2",()=>{
 it("reads actual persisted risk objects and legacy arrays",()=>{
  expect(hasStructuredRisks({risks:["drawdown"],opportunity_cost:"cash"})).toBe(true);
  expect(hasStructuredRisks(["drawdown"])).toBe(true);
  for(const v of [null,{},[],{risks:[]},{risks:["  "]},{opportunity_cost:"cash"},{risks:"text"}])expect(hasStructuredRisks(v)).toBe(false);
 });
 it("aligns only actual shared dates and excludes future observations",()=>{
  const series={a:[{date:"2026-12-10",index:1},{date:"2026-12-11",index:1.02},{date:"2026-12-12",index:3}],b:[{date:"2026-12-10",index:1},{date:"2026-12-11",index:0.99}]};
  const bm=[{date:"2026-12-10",index:100},{date:"2026-12-11",index:101},{date:"2026-12-12",index:102}];
  const r=alignedWindow(series,bm,"2026-12-11");
  expect(r.intervals).toBe(1);expect(r.rows[0].excessPct).toBeCloseTo(1);expect(r.rows[1].excessPct).toBeCloseTo(-2);
  expect(alignedWindow({...series,c:[]},bm,"2026-12-11").rows.every(x=>x.returnPct===null)).toBe(true);
 });
 it("does not infer incremental returns from paired actions",()=>{
  const r=incrementalReview([{signal:"sell",action:"sell",ai_status:"completed",cost:.1},{signal:"sell",action:"hold",ai_status:"completed",cost:.2},{signal:"sell",action:null,ai_status:"busy",cost:0}]);
  expect(r.confirmed).toBe(1);expect(r.vetoes).toBe(1);expect(r.failedOrPending).toBe(1);expect(r.pnlIncrement).toBeNull();
 });
 it("tracks changes only across compatible rubric versions and evidence sessions",()=>{
  const a={id:"buffy",score:10,coverage:85,metrics:[{id:"risk",score:10,checks:[{label:"Riesgos documentados",ok:true}]}]};
  const old={...a,score:7,metrics:[{id:"risk",score:7,checks:[{label:"Riesgos documentados",ok:false}]}]};
  const previous={rubricVersion:"benchy-v2",date:"2026-12-10",agents:[old]};
  const r=compareAudits([a],previous,[],"benchy-v2","2026-12-11");
  expect(r.agents[0].delta).toBe(3);expect(r.agents[0].checks[0].status).toBe("resolved");
  expect(compareAudits([a],previous,[],"benchy-v1","2026-12-11").agents[0].delta).toBeNull();
  expect(compareAudits([a],previous,[],"benchy-v2","2026-12-10").agents[0].delta).toBeNull();
 });
});