import {digest} from "./research-protocol";
import {outperformanceTest} from "../metrics/significance";
import {blockBootstrapCI} from "./robust-analysis";
const hash=(s:string)=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
const iso=(s:string)=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export const PAPER_AGENTS=["John","Buffy","Cliff","Ed","Aurora"] as const;
export type PairedContract={agent:typeof PAPER_AGENTS[number];candidateId:string;championSource:string;championVersion:string;challengerSource:string;challengerVersion:string;executionHash:string;riskPolicyHash:string;anchor:string;expectedSessions:string[];familySize:number};
export type PaperEvidence={source:string;version:string;executionHash:string;riskPolicyHash:string;currency:"USD";mode:"paper";netOfFees:true;netOfAiCosts:true;verifiedBy:string;sourceHash:string;points:{date:string;nav:number}[]};
export function validatePairedContract(c:PairedContract){
 if(!PAPER_AGENTS.includes(c.agent)||![c.candidateId,c.executionHash,c.riskPolicyHash].every(hash)||![c.championSource,c.championVersion,c.challengerSource,c.challengerVersion].every(x=>typeof x==="string"&&x.trim().length>0&&x.length<=160)||c.championSource===c.challengerSource||!iso(c.anchor)||c.expectedSessions.length!==252||c.expectedSessions.some((s,i)=>!iso(s)||s<=(i?c.expectedSessions[i-1]:c.anchor))||!Number.isInteger(c.familySize)||c.familySize<1||c.familySize>100)throw Error("Invalid matched paper contract");
 return {id:digest(c),...c};
}
function stats(values:number[]){
 const nav=values.map(n=>n/values[0]);let peak=1,dd=0;
 for(const n of nav){peak=Math.max(peak,n);dd=Math.max(dd,1-n/peak);}
 const returns=values.slice(1).map((v,i)=>v/values[i]-1);
 return {returnPct:(nav.at(-1)!-1)*100,drawdownPct:dd*100,returns};
}
export function evaluatePairedPaper(c:PairedContract,champion:PaperEvidence,challenger:PaperEvidence){
 validatePairedContract(c);
 const expected=[c.anchor,...c.expectedSessions];
 for(const [e,source,version] of [[champion,c.championSource,c.championVersion],[challenger,c.challengerSource,c.challengerVersion]] as const){
  if(e.source!==source||e.version!==version||e.executionHash!==c.executionHash||e.riskPolicyHash!==c.riskPolicyHash||e.currency!=="USD"||e.mode!=="paper"||e.netOfFees!==true||e.netOfAiCosts!==true||!hash(e.sourceHash)||!e.verifiedBy?.trim()||e.verifiedBy.length>120||e.points.length!==expected.length||e.points.some((p,i)=>p.date!==expected[i]||!Number.isFinite(p.nav)||p.nav<=0))return {status:"blocked" as const,reason:"Incomplete or incompatible execution, costs, versions or calendar",promotionAllowed:false as const};
 }
 const a=stats(champion.points.map(p=>p.nav)),b=stats(challenger.points.map(p=>p.nav)),active=b.returns.map((v,i)=>Math.log1p(v)-Math.log1p(a.returns[i])),test=outperformanceTest(active),p=test.pValue===null?null:Math.min(1,test.pValue*c.familySize),excess=b.returnPct-a.returnPct;
 const eligible=p!==null&&p<.05&&(test.meanDailyExcess??0)>0&&excess>=1&&b.drawdownPct<=a.drawdownPct;
 return {status:eligible?"review_ready" as const:"rejected" as const,champion:{returnPct:a.returnPct,drawdownPct:a.drawdownPct},challenger:{returnPct:b.returnPct,drawdownPct:b.drawdownPct},excessPct:excess,pAdjusted:p,bootstrap:blockBootstrapCI(active),sessions:252,evidenceHashes:[champion.sourceHash,challenger.sourceHash],promotionAllowed:false as const,limitations:"Requires separately verified paper sources; a matching contract assertion alone is not proof of equivalent execution. Human review only."};
}
