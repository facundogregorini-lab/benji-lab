import {describe,expect,it} from "vitest";
import {EvidenceIndex} from "./lean-evidence";
const out=JSON.stringify({source:"sec:companyfacts",values:Array.from({length:100},(_,i)=>i)});
const r={name:"get_company_fundamentals",args:'{"symbol":"AAPL"}',output:out,ref:"research:0"};
describe("lossless duplicate evidence challenger",()=>{
 it("references only exact previously visible evidence",()=>{
  const idx=new EvidenceIndex([r]);const next=idx.observe({...r,ref:"tool_call:1"});
  expect(next.evidenceRef).toBe("research:0");expect(next.output.length).toBeLessThan(out.length);
 });
 it("does not reuse a changed result, tool or argument",()=>{
  const idx=new EvidenceIndex([r]);
  for(const n of [{...r,output:out+" "},{...r,name:"other"},{...r,args:'{"symbol":"MSFT"}'}])expect(idx.observe({...n,ref:"tool_call:2"}).output).toBe(n.output);
 });
 it("preserves unavailable or erroneous results",()=>{
  const idx=new EvidenceIndex();for(const output of ['{"error":"unavailable"}','{"available":false}']) {
   const record={...r,output};idx.observe(record);expect(idx.observe({...record,ref:"tool_call:1"}).evidenceRef).toBeUndefined();
  }
 });
 it("uses the original full tool response for subsequent repeats",()=>{
  const idx=new EvidenceIndex();expect(idx.observe({...r,ref:"tool_call:a"}).output).toBe(out);
  expect(idx.observe({...r,ref:"tool_call:b"}).evidenceRef).toBe("tool_call:a");
  expect(idx.observe({...r,ref:"tool_call:c"}).evidenceRef).toBe("tool_call:a");
 });
});
