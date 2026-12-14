import {describe,it,expect} from "vitest";
import {frozenPacket,pairOutputCap,compareFrozenArms} from "./frozen-lean-replay";
import {worstCaseCallCost,zeroUsage,type Pricing} from "./pricing";
const p:Pricing={model:"astra",input:8,cacheWrite:10,cachedInput:.4,output:40,source:"test"};
describe("isolated paired replay",()=>{
 it("reserves both requests and uses the same ceiling",()=>{
  const cap=pairOutputCap([12000,10000],1,12000,p);
  expect(cap).toBe(9750);
  expect(worstCaseCallCost(12000,cap,p)+worstCaseCallCost(10000,cap,p)).toBeLessThanOrEqual(1+1e-10);
 });
 it("rejects a pair that cannot afford both inputs plus minimum outputs",()=>{
  expect(pairOutputCap([50000,50000],1,12000,p)).toBe(0);
  expect(pairOutputCap([1000,1000],2,12000,p)).toBe(0);
  expect(pairOutputCap([1000],1,12000,p)).toBe(0);
 });
 it("preserves every archived tool call and never drops an error",()=>{
  const calls=[{name:"get_news",arguments:"{}",output:'{"error":"unavailable"}'},{name:"get_price_history",arguments:"{}",output:'{"weekly_closes":[]}'}];
  const packet=JSON.parse(frozenPacket({market:1},calls,true));
  expect(packet.snapshot).toEqual({market:1});expect(packet.archived_tool_results.map((x:{output:{encoding:string;value:unknown}})=>x.output)).toEqual(calls.map(c=>({encoding:"json",value:JSON.parse(c.output)})));
 });
 it("does not mark failed or invalid replies as comparable",()=>{
 const a={status:"incomplete",output:null,usage:zeroUsage(),elapsedMs:1,model:"astra"};
 expect(compareFrozenArms(a,{...a,status:"completed"},p).comparable).toBe(false);
 });
});

it("preserves malformed strings and avoids escaping nested structured facts",()=>{
 const calls=[{name:"get_news",arguments:'{"symbol":"AAPL"}',output:"not valid JSON \" text"},{name:"get_company_fundamentals",arguments:'{"symbol":"AAPL"}',output:'{"source":"SEC","value":123.456,"filed":"2026-12-10"}'}];
 const packet=JSON.parse(frozenPacket({x:"quoted \" text"},calls));
 expect(packet.archived_tool_results[0].output).toEqual({encoding:"raw",value:calls[0].output});
 expect(packet.archived_tool_results[1].output.value).toEqual(JSON.parse(calls[1].output));
 expect(packet.archived_tool_results[1].arguments.value).toEqual({symbol:"AAPL"});
});
