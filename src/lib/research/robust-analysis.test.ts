import {describe,it,expect} from "vitest";
import {matchedControl,blockBootstrapCI,fullFamilyAdjust,fixedPortfolio} from "./robust-analysis";
const r=Array.from({length:80},(_,i)=>Math.sin(i)*.01+.001);
describe("research diagnostics",()=>{
 it("matches fixed exposure and is reproducible",()=>{const x=matchedControl(r,r,1);expect(x.meanDailyExcess).toBe(0);expect(blockBootstrapCI(r)).toEqual(blockBootstrapCI(r));});
 it("counts failed tests in family",()=>{expect(fullFamilyAdjust([.01,null,.03])).toEqual([.03,1,.06]);});
 it("keeps portfolio constraints",()=>{expect(fixedPortfolio([r,r],[.25,.25]).cashWeight).toBe(.5);expect(()=>fixedPortfolio([r,r],[.8,.8])).toThrow();});
});
