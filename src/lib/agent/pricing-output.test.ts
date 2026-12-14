import {describe,expect,it} from "vitest";
import {affordableOutputTokens,costUsd,worstCaseCallCost,type Pricing} from "./pricing";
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

describe("mutually exclusive cache pricing",()=>{
 it("charges a mix of cache reads, writes and uncached input once, and does not add reasoning twice",()=>{
  expect(costUsd({input_tokens:1000,cached_tokens:300,cache_write_tokens:500,output_tokens:100,reasoning_tokens:60},pricing)).toBeCloseTo((200*8+300*0.4+500*10+100*40)/1e6,12);
 });
 it("handles actual Buffy final response and preserves a conservative bound",()=>{
  const usage={input_tokens:51299,cached_tokens:32420,cache_write_tokens:17827,output_tokens:23209,reasoning_tokens:14644};
  const actual=costUsd(usage,pricing);
  expect(actual).toBeCloseTo(1.128014,6);
  expect(worstCaseCallCost(usage.input_tokens,usage.output_tokens,pricing)).toBeGreaterThanOrEqual(actual);
 });
 it("charges an all-write input at the write rate, not the sum of input and write rates",()=>{
  expect(costUsd({input_tokens:1000000,cached_tokens:0,cache_write_tokens:1000000,output_tokens:0,reasoning_tokens:0},pricing)).toBe(10);
  expect(worstCaseCallCost(1000000,0,pricing)).toBe(10);
 });
 it("clamps inconsistent cache counts to total input",()=>{
  expect(costUsd({input_tokens:100,cached_tokens:80,cache_write_tokens:50,output_tokens:0,reasoning_tokens:0},pricing)).toBeCloseTo((80*0.4+20*10)/1e6,12);
 });
});
