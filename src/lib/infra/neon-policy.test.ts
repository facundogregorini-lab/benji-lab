import {describe,it,expect} from "vitest";
import {classifyNeonUsage,NEON_LIMITS,allowBudgetControl} from "./neon-policy";
const now=Date.parse("2026-12-14T14:00:00Z");
const s={transferBytes:0,computeSeconds:0,periodEnd:"2027-01-01T00:00:00Z",observedAt:"2026-12-14T13:55:00Z"};
describe("Neon budget admission",()=>{
 it("fails closed when the usage is unavailable, stale or from a prior period",()=>{
  expect(classifyNeonUsage(null,now).allowHistorical).toBe(false);
  expect(classifyNeonUsage({...s,observedAt:"2026-12-14T12:00:00Z"},now).level).toBe("unknown");
  expect(classifyNeonUsage({...s,periodEnd:s.observedAt},now).allowHistorical).toBe(false);
 });
 it("pauses historical work at 70% and reserves emergency capacity",()=>{
  for(const [ratio,level] of [[.49,"normal"],[.5,"warning"],[.7,"research_paused"],[.85,"critical"],[.95,"emergency"]] as const){
   const result=classifyNeonUsage({...s,transferBytes:NEON_LIMITS.transferBytes*ratio},now);
   expect(result.level).toBe(level);expect(result.allowHistorical).toBe(ratio<.7);
  }
 });
 it("uses the most constrained resource and never accepts invalid counters",()=>{
  expect(classifyNeonUsage({...s,computeSeconds:NEON_LIMITS.computeSeconds*.96},now).level).toBe("emergency");
  expect(classifyNeonUsage({...s,transferBytes:NaN},now).allowHistorical).toBe(false);
  expect(classifyNeonUsage({...s,transferBytes:5358157888},now).level).toBe("emergency");
 });
});

it("distinguishes bounded ledger control from historical work without bypassing emergency",()=>{const usage={...s,transferBytes:4_000_000_000};expect(classifyNeonUsage(usage,now).allowHistorical).toBe(false);expect(allowBudgetControl(usage,now)).toBe(true);expect(allowBudgetControl({...s,transferBytes:5_479_477_241},now)).toBe(false);expect(allowBudgetControl(null,now)).toBe(false);});
