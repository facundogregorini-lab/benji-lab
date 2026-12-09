import {describe,it,expect} from "vitest";
import {defaultConfig,experimentConfigSchema} from "./config";
import {accountSlotFor,configForAgent,eligibleAgents,profileFor,type AgentIdentity} from "./agent-routing";
const id="2b74fc9c-a44a-4ea7-96fa-52738507aa82";
const other="e62093ae-971f-4e89-89bc-14b43ab7a738";
const base=defaultConfig();
const profile={id,name:"Momentum",model:"gpt-6.2-astra",mandate:"Priorizar momentum a seis meses.",risk:{...base.risk,max_position_weight:.1},analysis_frequency:"weekly_only",rebalance_frequency:"monthly",max_run_cost_usd:.8,monthly_limit_usd:8,status:"active",account_slot:2,account_fingerprint:"a".repeat(64)};
const cfg=experimentConfigSchema.parse({...base,primary_account_fingerprint:"b".repeat(64),agent_profiles:[profile]});
const main:AgentIdentity={id:"main",slug:"ai-main",model:base.model,start_date:"2026-12-10",kind:"ai_agent",active:true};
const p:AgentIdentity={id,slug:"agent-"+id,model:profile.model,start_date:"2026-12-11",kind:"ai_agent",active:true};
describe("independent investment agents",()=>{
 it("keeps primary account and risk unchanged",()=>{expect(accountSlotFor(main,cfg)).toBe(1);expect(configForAgent(main,cfg).risk.max_position_weight).toBe(.2)});
 it("uses each strategy's risk, cadence and account, even with same model",()=>{expect(accountSlotFor(p,cfg)).toBe(2);expect(configForAgent(p,cfg).risk.max_position_weight).toBe(.1);expect(configForAgent(p,cfg).rebalance_frequency).toBe("monthly");expect(configForAgent(p,cfg).budget.max_run_cost_usd).toBe(.8)});
 it("never schedules a future agent, benchmark, inactive or unbound account",()=>{expect(eligibleAgents([main,p],cfg,"2026-12-10")).toEqual([main]);expect(eligibleAgents([main,p,{...p,id:other},{...p,kind:"passive_benchmark"},{...p,active:false}],cfg,"2026-12-11")).toEqual([main,p])});
 it("fails closed on wrong identity or model",()=>{expect(profileFor({...p,model:"unknown"},cfg)).toBeUndefined();expect(()=>accountSlotFor({...p,slug:"agent-other"},cfg)).toThrow()});
 it("rejects duplicate account slots and identity",()=>{expect(()=>experimentConfigSchema.parse({...cfg,agent_profiles:[profile,{...profile,id:other,name:"Value"}]})).toThrow();expect(()=>experimentConfigSchema.parse({...cfg,agent_profiles:[{...profile,account_fingerprint:cfg.primary_account_fingerprint}]})).toThrow()});
});