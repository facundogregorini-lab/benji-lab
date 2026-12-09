import {riskConfigSchema,type RiskConfig} from "./config";
import type {Analysis} from "@/lib/agent/schema";
export const hasDelegation=(r:RiskConfig)=>r.position_limit_mode==="model"||r.sector_limit_mode==="model"||r.count_limit_mode==="model";
/** Only explicitly delegated keys can be chosen by the decision model. */
export function resolveRisk(r:RiskConfig,policy:Analysis["risk_policy"],universeSize:number):RiskConfig{
 if(!hasDelegation(r))return r;
 if(!policy||!policy.rationale.trim())throw Error("Falta política de concentración justificada por el decisor");
 const result={...r};
 if(r.position_limit_mode==="model")result.max_position_weight=policy.max_position_weight;
 else if(Math.abs(policy.max_position_weight-r.max_position_weight)>1e-8)throw Error("El decisor modificó el límite fijo por activo");
 if(r.sector_limit_mode==="model")result.max_sector_weight=policy.max_sector_weight;
 else if(Math.abs(policy.max_sector_weight-r.max_sector_weight)>1e-8)throw Error("El decisor modificó el límite fijo por sector");
 if(r.count_limit_mode==="model")result.max_positions=policy.max_positions;
 else if(policy.max_positions!==r.max_positions)throw Error("El decisor modificó la cantidad fija");
 if(result.max_positions>universeSize&&r.count_limit_mode==="model")throw Error("Cantidad superior al universo disponible");
 return riskConfigSchema.parse(result);
}
/** Preserve analysis-time limits and any newly fixed tighter limits. */
export function executionRisk(current:RiskConfig,recorded:unknown):RiskConfig{
 const original=riskConfigSchema.parse(recorded);
 return {...current,
 max_position_weight:Math.min(original.max_position_weight,current.position_limit_mode==="model"?1:current.max_position_weight),
 max_sector_weight:Math.min(original.max_sector_weight,current.sector_limit_mode==="model"?1:current.max_sector_weight),
 max_positions:Math.min(original.max_positions,current.count_limit_mode==="model"?600:current.max_positions)};
}
