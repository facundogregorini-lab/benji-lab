import {describe,it,expect} from "vitest";
import {calculateResearchReserve} from "./shared-budget";
const b={globalCap:40,globalSpent:20,trainingMonthlyCap:10,trainingMonthlySpent:2,trainingLifetimeCap:30,trainingLifetimeSpent:5,benjiMonthlyCap:10,benjiMonthlySpent:3,researchMonthlySpent:2,setCap:1,setSpent:.25,worstCaseUsd:.5};
describe("shared model research reservation",()=>{
 it("admission uses most restrictive remaining cap",()=>{expect(calculateResearchReserve(b).allowed).toBe(true);expect(calculateResearchReserve({...b,globalSpent:39.9}).allowed).toBe(false);expect(calculateResearchReserve({...b,benjiMonthlySpent:9.8}).allowed).toBe(false);expect(calculateResearchReserve({...b,researchMonthlySpent:9.8}).allowed).toBe(false);expect(calculateResearchReserve({...b,setSpent:.8}).allowed).toBe(false);});
 it("fails closed on missing or invalid limits",()=>{expect(calculateResearchReserve({...b,trainingLifetimeCap:NaN}).allowed).toBe(false);expect(calculateResearchReserve({...b,globalCap:-1}).allowed).toBe(false);});
});
