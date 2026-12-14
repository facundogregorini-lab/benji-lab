import {describe,it,expect} from "vitest";
import {parseProjectUsage,classifyNeonUsage} from "./neon-policy";
const now=Date.parse("2026-12-14T14:00:00Z");
const project={id:"prod",data_transfer_bytes:5358157888,compute_time_seconds:43695,consumption_period_start:"2026-12-01T00:00:00Z",consumption_period_end:"2027-01-01T00:00:00Z"};
describe("Free project detail counters",()=>{
 it("recognizes actual exhausted usage and legitimate zero",()=>{
  expect(classifyNeonUsage(parseProjectUsage({project},"prod",now),now).level).toBe("emergency");
  expect(classifyNeonUsage(parseProjectUsage({project:{...project,data_transfer_bytes:0,compute_time_seconds:0}},"prod",now),now).level).toBe("normal");
 });
 it("fails closed on malformed, missing, wrong-project or expired counters",()=>{
  for(const p of [null,{},{...project,id:"other"},{...project,data_transfer_bytes:null},{...project,compute_time_seconds:-1},{...project,data_transfer_bytes:"0"},{...project,consumption_period_start:"2027-01-01T00:00:00Z"},{...project,consumption_period_end:"2026-12-01T00:00:00Z"}]){
   expect(parseProjectUsage({project:p},"prod",now)).toBeNull();
  }
 });
});
