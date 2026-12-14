import {describe,it,expect} from "vitest";
import {sharedPublicEvidence,type PublicEvidenceRun} from "./shared-public-evidence";
const args='{"symbol":"AAPL"}';
const common={name:"get_company_fundamentals",arguments:args,output:'{"symbol":"AAPL","source":"sec:companyfacts:CIK1","latest_filed":"2026-12-10","ttm":{"revenue":100}}'};
const privateCall={name:"get_portfolio",arguments:"{}",output:'{"cash":100}'};
const a:PublicEvidenceRun={participantId:"buffy",session:"2026-12-14",priceCutoff:"2026-12-11",filingCutoff:"2026-12-11",sourceIdentity:"EDGAR and Alpaca",calls:[common,common,privateCall]};
const b={...a,participantId:"cliff"};
describe("shared exact public evidence",()=>{
 it("deduplicates only identical public evidence with matching source and cutoff",()=>{
  const result=sharedPublicEvidence(a,b);expect(result).toHaveLength(1);expect(result[0].output).toBe(common.output);
 });
 it("rejects cross-session, cross-source, self and modified results",()=>{
  for(const other of [a,{...b,session:"2026-12-15"},{...b,sourceIdentity:"other"},{...b,priceCutoff:"2026-12-10"},{...b,calls:[{...common,output:common.output.replace("100","101")}]}])expect(sharedPublicEvidence(a,other)).toEqual([]);
 });
 it("does not share future, missing or private evidence",()=>{
  const future={...common,output:common.output.replace("2026-12-10","2026-12-12")};
  const x={...a,calls:[future,privateCall]},y={...b,calls:[future,privateCall]};
  expect(sharedPublicEvidence(x,y)).toEqual([]);
 });
});
