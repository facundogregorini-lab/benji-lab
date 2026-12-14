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
