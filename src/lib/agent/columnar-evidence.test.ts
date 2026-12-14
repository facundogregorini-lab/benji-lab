import {describe,it,expect} from "vitest";
import {packToolEvidence,unpackRows} from "./columnar-evidence";
describe("lossless financial evidence encoding",()=>{
 const rows=Array.from({length:8},(_,i)=>({period_end:"2026-09-30",filed:"2026-11-05",value:i,fy:2026,fp:"Q3"}));
 it("round-trips all financial facts without changing values, dates or order",()=>{
  const orig={source:"SEC",latest_filed:"2026-11-05",annual:{revenue:rows},quarterly:{revenue:rows},missing:["x"]};
  const raw=JSON.stringify(orig),packed=packToolEvidence("get_company_fundamentals",raw),decoded=JSON.parse(packed);
  expect(packed.length).toBeLessThan(raw.length);expect(decoded.annual.revenue.encoding).toBe("columnar-v1");
  decoded.annual.revenue=unpackRows(decoded.annual.revenue);decoded.quarterly.revenue=unpackRows(decoded.quarterly.revenue);
  expect(decoded).toEqual(orig);
 });
 it("never fills missing keys or rewrites malformed or failed tool results",()=>{
  const raw=JSON.stringify({annual:{revenue:[{v:1},{v:2,fy:2026}]}});
  expect(packToolEvidence("get_company_fundamentals",raw)).toBe(raw);
  expect(packToolEvidence("get_company_fundamentals",'{"error":"missing"}')).toBe('{"error":"missing"}');
  expect(packToolEvidence("get_news","not-json")).toBe("not-json");
 });
 it("preserves every weekly price and date",()=>{
  const weekly_closes=Array.from({length:60},(_,i)=>({d:"2026-11-05",c:i+.123}));
  const raw=JSON.stringify({weekly_closes}),packed=packToolEvidence("get_price_history",raw);
  expect(packed.length).toBeLessThan(raw.length);expect(unpackRows(JSON.parse(packed).weekly_closes)).toEqual(weekly_closes);
 });
});
