import {describe,it,expect} from "vitest";
import {deflatedSharpe,runWalkForward} from "./walk-forward";
import {digest,type Dataset} from "./research-protocol";
const bars=Array.from({length:700},(_,i)=>({date:new Date(Date.UTC(2020,0,i+1)).toISOString().slice(0,10),open:100+i*.1+Math.sin(i/5),close:100+i*.1+Math.cos(i/5)}));
const d:Dataset={symbol:"TEST",source:"synthetic",adjustment:"all",bars,expectedSessions:bars.map(b=>b.date),sha256:digest(bars)};
const c={evaluationStart:bars[400].date,end:bars[639].date,trainSessions:120,testSessions:60,costBps:10,stressBps:25,maxSleeves:2,maxWeight:.4};
describe("walk-forward diagnostics",()=>{
 it("selects using strictly prior windows",()=>{const r=runWalkForward(d,c,[{kind:"trend",lookback:20},{kind:"momentum",lookback:50}]);expect(r.folds).toHaveLength(4);expect(r.folds.every(f=>f.trainEnd<f.testStart)).toBe(true);expect(r.promotionAllowed).toBe(false);});
 it("does not change first-fold selection if test prices change",()=>{const b=bars.map((x,i)=>i>=400?{...x,close:x.close*1.1}:x);const s=[{kind:"trend" as const,lookback:20},{kind:"momentum" as const,lookback:50}];expect(runWalkForward({...d,bars:b,sha256:digest(b)},c,s).folds[0].selected).toEqual(runWalkForward(d,c,s).folds[0].selected);});
 it("returns bounded diagnostic probabilities",()=>{const r=Array.from({length:100},(_,i)=>Math.sin(i)*.01+.001);const x=deflatedSharpe(r,[.01,.02,.03]);expect(x?.probability).toBeGreaterThanOrEqual(0);expect(x?.probability).toBeLessThanOrEqual(1);});
});
