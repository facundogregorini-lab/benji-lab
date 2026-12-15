import {describe,it,expect} from "vitest";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {digest,validateDataset,planNext,runResearch,freezeCandidate,evaluateFrozen,type Dataset,type Plan} from "./research-protocol";
import {executeResearchCycle,loadReports} from "./research-journal";
const bars=Array.from({length:550},(_,i)=>({date:new Date(Date.UTC(2020,0,i+1)).toISOString().slice(0,10),open:100+i/10+Math.sin(i/7),close:100+i/10+Math.cos(i/7)}));
const data:Dataset={symbol:"TEST",source:"synthetic fixture",adjustment:"all",bars,expectedSessions:bars.map(b=>b.date),sha256:digest(bars)};
const plan:Plan={development:{start:bars[260].date,end:bars[339].date},validation:{start:bars[340].date,end:bars[419].date},observed:{start:bars[420].date,end:bars[499].date},costBps:10,stressBps:25,maxCandidates:3};
describe("Benji offline research cycle",()=>{
 it("validates dates and dataset digest",()=>{validateDataset(data);expect(()=>validateDataset({...data,sha256:"wrong"})).toThrow();expect(()=>validateDataset({...data,expectedSessions:data.expectedSessions.slice(1)})).toThrow();});
 it("generates a bounded distinct catalog",()=>{expect(planNext([],3)).toHaveLength(3);expect(planNext([],100)).toHaveLength(40);});
 it("does not allow historical promotion",()=>{const r=runResearch(data,plan);expect(r.results).toHaveLength(3);expect(r.promotionAllowed).toBe(false);expect(r.aiCostUsd).toBe(0);expect(r).toEqual(runResearch(data,plan));});
 it("rejects overlapping windows",()=>{expect(()=>runResearch(data,{...plan,validation:plan.development})).toThrow();});
 it("persists evidence and skips already tried hypotheses",()=>{const dir=mkdtempSync(join(tmpdir(),"benji-test-"));try{const a=executeResearchCycle(dir,data,plan),b=executeResearchCycle(dir,data,plan);expect(a.status).toBe("completed");expect(b.status).toBe("completed");const r=loadReports(dir);expect(r).toHaveLength(2);expect(new Set(r.flatMap(x=>x.results.map(y=>y.id))).size).toBe(6);}finally{rmSync(dir,{recursive:true,force:true});}});
 it("only evaluates a frozen prospective sample when complete",()=>{const sessions=bars.slice(420,480).map(b=>b.date),f=freezeCandidate("TEST",{kind:"trend",lookback:20},25,sessions,new Date(bars[419].date+"T00:00:00Z"));expect(evaluateFrozen(data,f).status).toBe("review_only");const partial=bars.slice(0,450);expect(evaluateFrozen({...data,bars:partial,expectedSessions:partial.map(x=>x.date),sha256:digest(partial)},f).status).toBe("waiting_or_incomplete");expect(()=>freezeCandidate("TEST",{kind:"trend",lookback:20},25,sessions,new Date(bars[420].date+"T00:00:00Z"))).toThrow();});
});
