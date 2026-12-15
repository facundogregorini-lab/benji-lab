import {describe,it,expect} from "vitest";
import {buildSecSample,SAMPLE_ISSUERS} from "./sec-pit-sample";
import type {CompanyFacts} from "../integrations/sec/fundamentals";
const base={end:"2019-12-31",form:"10-K",accn:"0000320193-20-000001",filed:"2020-02-01",val:100};
const cf={cik:320193,entityName:"fixture",facts:{"us-gaap":{"Assets":{units:{USD:[base,{...base,val:999,filed:"2020-04-01",accn:"0000320193-20-000002"}]}},"NetIncomeLoss":{units:{USD:[{...base,start:"2019-01-01",val:10}]}}}}} as CompanyFacts;
describe("SEC filing-time sample",()=>{it("excludes same-day and future restatements",()=>{const r=buildSecSample(cf,SAMPLE_ISSUERS[0]);expect(r.snapshots.find(x=>x.asOf==="2020-04-01")?.values.Assets?.value).toBe(100);expect(r.snapshots.find(x=>x.asOf==="2020-07-01")?.values.Assets?.value).toBe(999);expect(r.snapshots.find(x=>x.asOf==="2019-10-01")?.values.Assets).toBeNull();});it("rejects an identity mismatch",()=>expect(()=>buildSecSample(cf,SAMPLE_ISSUERS[1])).toThrow());});
