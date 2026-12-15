import {describe,it,expect} from "vitest";
import {admitResearchCall,buildResearchBrief,acceptModelProposals,proposeWithBudget} from "./model-planner";
describe("Benji research proposal admission",()=>{
 it("fails closed if any budget is insufficient",()=>{expect(admitResearchCall({sharedRemainingUsd:.1,researchRemainingUsd:10,setRemainingUsd:1,worstCaseUsd:.2})).toBe(false);});
 it("rejects arbitrary strategy or configuration",()=>{expect(()=>acceptModelProposals({proposals:[{strategy:{kind:"shell",command:"x"},reason:"invalid executable proposal"}]},[])).toThrow();});
 it("does not submit without shared reservation",async()=>{let calls=0;const r=await proposeWithBudget(buildResearchBrief([]),[],{sharedRemainingUsd:1,researchRemainingUsd:1,setRemainingUsd:1,worstCaseUsd:.2},{reserve:async()=>false,submit:async()=>{calls++;return {};}});expect(r.status).toBe("blocked");expect(calls).toBe(0);});
});
