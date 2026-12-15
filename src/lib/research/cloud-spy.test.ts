import {describe,it,expect} from "vitest";
import {buildCloudDataset,evaluateCloudDataset} from "./cloud-spy";
const calendar=Array.from({length:3997},(_,i)=>({date:new Date(Date.UTC(2016,0,i+1)).toISOString().slice(0,10)})).filter(x=>{const w=new Date(x.date+"T12:00:00Z").getUTCDay();return w>0&&w<6&&x.date<="2026-12-10";});
const bars=calendar.map((x,i)=>({t:x.date+"T05:00:00Z",o:100+i*.05,c:100+i*.05+Math.sin(i/10)}));
describe("Cloud-only SPY ingestion",()=>{
 it("requires an independently supplied complete calendar",()=>{expect(()=>buildCloudDataset(bars.slice(1),calendar)).toThrow();expect(()=>buildCloudDataset([...bars,bars[0]],calendar)).toThrow();});
 it("runs a bounded aggregate report without prices",()=>{const d=buildCloudDataset(bars,calendar);const r=evaluateCloudDataset(d);expect(r.attempted).toBe(40);expect(r.completed).toBe(40);expect(r.promotionAllowed).toBe(false);expect(r.aiCostUsd).toBe(0);expect(r).not.toHaveProperty("bars");});
});
