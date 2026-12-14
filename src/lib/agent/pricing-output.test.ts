import {describe,expect,it} from "vitest";
import {affordableOutputTokens,worstCaseCallCost,type Pricing} from "./pricing";
const pricing:Pricing={model:"gpt-6.3-astra",input:8,cacheWrite:10,cachedInput:0.4,output:40,source:"test"};
describe("budgeted output ceiling",()=>{
 it("allows a 64k final response for the observed Cliff input within its remaining budget",()=>{
  const input=52683,available=5-0.103274-0.819438;
  const tokens=affordableOutputTokens(worstCaseCallCost(input,0,pricing),available,64000,pricing);
  expect(tokens).toBe(64000);
  expect(worstCaseCallCost(input,tokens,pricing)).toBeLessThanOrEqual(available);
 });
 it("reduces a retry ceiling to the remaining budget and does not exceed it",()=>{
  const input=52683,available=5-2.363514;
  const tokens=affordableOutputTokens(worstCaseCallCost(input,0,pricing),available,64000,pricing);
  expect(tokens).toBeGreaterThan(32000);
  expect(tokens).toBeLessThan(64000);
  expect(worstCaseCallCost(input,tokens,pricing)).toBeLessThanOrEqual(available+1e-10);
 });
 it("does not request output if input or minimum output cannot fit",()=>{
  expect(affordableOutputTokens(3,2.99,64000,pricing)).toBe(0);
  expect(affordableOutputTokens(2,2.01,64000,pricing)).toBe(0);
  expect(affordableOutputTokens(Infinity,5,64000,pricing)).toBe(0);
 });
});
