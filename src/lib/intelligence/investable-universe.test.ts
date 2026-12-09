import { describe,it,expect } from "vitest";
import { filterInvestableUniverse } from "./investable-universe";
import { SECTOR_ETFS } from "@/lib/integrations/ssga/universe";
const sectors=Object.values(SECTOR_ETFS);
const members=Array.from({length:503},(_,i)=>({symbol:"T"+i,name:"Test "+i,sector:sectors[i%11],index_weight:null,cusip:null}));
const raw={asOf:"2026-12-08",members:[...members,{symbol:"2602335D",name:"unlisted",sector:sectors[0],index_weight:null,cusip:null}],sourceUrls:[],unmatched:[]};
const assets=members.map(m=>({symbol:m.symbol,status:"active",tradable:true,fractionable:true}));
describe("investable universe",()=>{
 it("excludes missing instruments without hardcoding the ticker",()=>{const r=filterInvestableUniverse(raw,assets);expect(r.members.length).toBe(503);expect(r.excluded).toEqual([{symbol:"2602335D",reason:"not_in_active_catalog"}]);});
 it("excludes nontradable instruments",()=>{const r=filterInvestableUniverse(raw,assets.map((a,i)=>i===0?{...a,tradable:false}:a));expect(r.members.length).toBe(502);expect(r.excluded).toContainEqual({symbol:"T0",reason:"not_tradable"});});
 it("rejects incomplete catalogs",()=>expect(()=>filterInvestableUniverse(raw,assets.slice(0,10))).toThrow());
 it("rejects duplicates",()=>expect(()=>filterInvestableUniverse({...raw,members:[...raw.members,members[0]]},assets)).toThrow());
});
