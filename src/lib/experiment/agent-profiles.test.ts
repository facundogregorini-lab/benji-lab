import {describe,it,expect} from "vitest";
import {defaultConfig,experimentConfigSchema,agentProfileSchema} from "./config";
const strategy={id:"2b74fc9c-a44a-4ea7-96fa-52738507aa82",name:"Value",model:"gpt-6.2-astra",mandate:"Priorizar empresas con margen de seguridad.",risk:defaultConfig().risk,analysis_frequency:"weekly_only",rebalance_frequency:"weekly",status:"draft"};
describe("agent profile configuration",()=>{
 it("preserves old experiments with no profiles",()=>expect(experimentConfigSchema.parse({}).agent_profiles).toEqual([]));
 it("allows distinct mandates with identical models",()=>{const c=experimentConfigSchema.parse({...defaultConfig(),agent_profiles:[strategy,{...strategy,id:"e62093ae-971f-4e89-89bc-14b43ab7a738",name:"Momentum",mandate:"Priorizar momentum de precios a seis meses."}]});expect(c.agent_profiles.length).toBe(2);expect(c.agent_profiles[0].model).toBe(c.agent_profiles[1].model);expect(c.agent_profiles[0].mandate).not.toBe(c.agent_profiles[1].mandate)});
 it("rejects unvalidated activation and invalid limits",()=>{expect(()=>agentProfileSchema.parse({...strategy,status:"active"})).toThrow();expect(()=>agentProfileSchema.parse({...strategy,risk:{...strategy.risk,max_position_weight:2}})).toThrow()});
});