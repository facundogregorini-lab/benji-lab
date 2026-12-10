import {describe,it,expect} from "vitest";
import {defaultConfig} from "./config";
import {resolveRisk,executionRisk} from "./risk-policy";
const base=defaultConfig().risk;
const chosen={max_position_weight:.35,max_sector_weight:.65,max_positions:25,rationale:"Concentración por valor relativo, correlación y liquidez."};
describe("delegated concentration controls",()=>{
 it("keeps legacy fixed rules unchanged",()=>expect(resolveRisk(base,null,503)).toEqual(base));
 it("allows the decision model to choose all three limits",()=>{
 const r={...base,position_limit_mode:"model" as const,sector_limit_mode:"model" as const,count_limit_mode:"model" as const};
 expect(resolveRisk(r,chosen,503)).toMatchObject({max_position_weight:.35,max_sector_weight:.65,max_positions:25,max_turnover_rebalance:base.max_turnover_rebalance});
 expect(()=>resolveRisk(r,null,503)).toThrow();
 expect(()=>resolveRisk(r,{...chosen,max_positions:504},503)).toThrow();
 expect(()=>resolveRisk(r,{...chosen,max_position_weight:1.1},503)).toThrow();
 });
 it("allows a single delegated limit but not modifications of fixed ones",()=>{
 const r={...base,position_limit_mode:"model" as const};
 expect(resolveRisk(r,{...chosen,max_sector_weight:base.max_sector_weight,max_positions:base.max_positions},503).max_position_weight).toBe(.35);
 expect(()=>resolveRisk(r,chosen,503)).toThrow();
 });
 it("does not loosen limits on orders already approved",()=>{
 const r={...base,position_limit_mode:"model" as const,sector_limit_mode:"model" as const,count_limit_mode:"model" as const};
 expect(executionRisk(r,base).max_position_weight).toBe(.2);
 expect(executionRisk({...base,max_position_weight:.1},resolveRisk(r,chosen,503)).max_position_weight).toBe(.1);
 expect(()=>executionRisk(r,{max_position_weight:-1})).toThrow();
 });
});