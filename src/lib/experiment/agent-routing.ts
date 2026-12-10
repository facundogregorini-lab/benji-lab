import type { AgentProfile, ExperimentConfig } from "./config";

export type AgentIdentity={id:string;slug:string;model:string|null;start_date:string|null;active:boolean;kind:string};
export function profileFor(p:AgentIdentity,c:ExperimentConfig):AgentProfile|undefined{
 return c.agent_profiles.find(a=>a.id===p.id&&p.slug==="agent-"+a.id&&a.model===p.model&&a.status==="active"&&p.kind==="ai_agent");
}
export function configForAgent(p:AgentIdentity,c:ExperimentConfig):ExperimentConfig{
 if(p.slug==="ai-main")return c;
 const a=profileFor(p,c);
 if(!a)throw Error("Agente sin mandato activo");
 return {...c,model:a.model,research:a.research??c.research,reasoning_effort_daily:a.reasoning_effort_daily??c.reasoning_effort_daily,reasoning_effort_weekly:a.reasoning_effort_weekly??c.reasoning_effort_weekly,risk:a.risk,analysis_frequency:a.analysis_frequency,rebalance_frequency:a.rebalance_frequency,budget:{...c.budget,max_run_cost_usd:Math.min(c.budget.max_run_cost_usd,a.max_run_cost_usd)}};
}
export function isInternalAgent(p:AgentIdentity,c:ExperimentConfig){return profileFor(p,c)?.execution_backend==="internal_paper";}
export function accountSlotFor(p:AgentIdentity,c:ExperimentConfig):number{
 if(p.slug==="ai-main")return 1;
 const a=profileFor(p,c);
 if(a?.execution_backend==="internal_paper")throw Error("Cartera interna: acceso al bróker prohibido");
 if(!a?.account_slot||!a.account_fingerprint)throw Error("Agente sin cuenta paper verificada");
 return a.account_slot;
}
export function eligibleAgents<T extends AgentIdentity>(parts:T[],c:ExperimentConfig,date:string){
 return parts.filter(p=>p.kind==="ai_agent"&&p.active&&!!p.start_date&&p.start_date<=date&&(p.slug==="ai-main"||!!profileFor(p,c)));
}
