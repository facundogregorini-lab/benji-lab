import {describe,it,expect} from "vitest";
import {sleeve,isCandidate,promotionGate,HOLDOUT_SESSIONS} from "./research-sleeve";
describe("research allocation sleeve",()=>{
 it("allocates capital once, leaves cash idle, and matches the champion series without future inputs",()=>{
 const r=sleeve([{date:"2026-01-01",champion:100,market:100},{date:"2026-01-02",champion:80,market:90},{date:"2026-01-03",champion:120,market:110}],50);
 expect(r.challenger.returnPct).toBeCloseTo(10);expect(r.champion.returnPct).toBeCloseTo(20);expect(r.challenger.drawdownPct).toBeCloseTo(10);expect(r.sessions).toBe(2);expect(promotionGate(r)).toBe(false);
 });
 it("rejects arbitrary candidates and duplicate or invalid marks",()=>{
 expect(isCandidate({kind:"hybrid",allocationPct:70,rationale:"A meaningful preregistered hypothesis"})).toBe(true);
 expect(isCandidate({kind:"hybrid",allocationPct:150,rationale:"A meaningful preregistered hypothesis"})).toBe(false);
 expect(()=>sleeve([{date:"a",champion:100,market:100},{date:"a",champion:90,market:90}],50)).toThrow();
 });
 it("only tests a fixed terminal sample and applies familywise alpha and materiality",()=>{
 const points=Array.from({length:HOLDOUT_SESSIONS+1},(_,i)=>({date:String(i).padStart(4,"0"),champion:100*Math.exp(-.002*i+.0001*(i%2)),market:100}));
 const r=sleeve(points,50);expect(r.sessions).toBe(HOLDOUT_SESSIONS);expect(promotionGate(r)).toBe(true);expect(promotionGate({...r,sessions:HOLDOUT_SESSIONS-1})).toBe(false);
 expect(promotionGate({...r,p:.02})).toBe(false);
 });
});
