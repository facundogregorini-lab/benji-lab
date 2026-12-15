export const NEON_LIMITS={transferBytes:5_000_000_000,computeSeconds:360_000,storageBytes:1_000_000_000} as const;
export type NeonUsage={transferBytes:number;computeSeconds:number;periodEnd:string;observedAt:string;storageBytes?:number};
export type InfraLevel="normal"|"warning"|"research_paused"|"critical"|"emergency"|"unknown";
export function classifyNeonUsage(s:NeonUsage|null,now=Date.now()):{level:InfraLevel;ratio:number|null;allowHistorical:boolean}{
 if(!s||!Number.isFinite(Date.parse(s.observedAt))||Date.parse(s.observedAt)>now+60_000||now-Date.parse(s.observedAt)>3600_000||!Number.isFinite(Date.parse(s.periodEnd))||Date.parse(s.periodEnd)<=now)return {level:"unknown",ratio:null,allowHistorical:false};
 const ratios=[s.transferBytes/NEON_LIMITS.transferBytes,s.computeSeconds/NEON_LIMITS.computeSeconds,...(s.storageBytes===undefined?[]:[s.storageBytes/NEON_LIMITS.storageBytes])];
 if(!ratios.every(x=>Number.isFinite(x)&&x>=0))return {level:"unknown",ratio:null,allowHistorical:false};
 const ratio=Math.max(...ratios);
 return {level:ratio>=.95?"emergency":ratio>=.85?"critical":ratio>=.70?"research_paused":ratio>=.50?"warning":"normal",ratio,allowHistorical:ratio<.70};
}

/** Project-detail counters are approximate current-period Postgres usage, not billing history.
 * Require actual integer counters and an active provider-reported period; never assume missing is zero. */
export function parseProjectUsage(body:unknown,projectId:string,now=Date.now()):NeonUsage|null{
 if(!body||typeof body!=="object"||!("project" in body))return null;
 const p=body.project;
 if(!p||typeof p!=="object")return null;
 const v=p as Record<string,unknown>;
 if(v.id!==projectId||typeof v.data_transfer_bytes!=="number"||typeof v.compute_time_seconds!=="number"||![v.data_transfer_bytes,v.compute_time_seconds].every(n=>Number.isSafeInteger(n)&&n>=0))return null;
 if(typeof v.consumption_period_start!=="string"||typeof v.consumption_period_end!=="string")return null;
 const start=Date.parse(v.consumption_period_start),end=Date.parse(v.consumption_period_end);
 if(!Number.isFinite(start)||!Number.isFinite(end)||start>now||end<=now||end<=start)return null;
 return {transferBytes:v.data_transfer_bytes,computeSeconds:v.compute_time_seconds,periodEnd:v.consumption_period_end,observedAt:new Date(now).toISOString()};
}

/** Control-plane classification only. Small ledger transactions are distinct from historical work,
 * but are not allowed in emergency, unknown, or exhausted quota states. No quota bypass. */
export function allowBudgetControl(s:NeonUsage|null,now=Date.now()){
 const result=classifyNeonUsage(s,now);
 return result.ratio!==null&&result.ratio<.95;
}
