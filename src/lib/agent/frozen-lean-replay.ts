import {costUsd,worstCaseCallCost,type Pricing,type Usage} from "./pricing";
import {analysisSchema,type Analysis} from "./schema";
import {packToolEvidence} from "./columnar-evidence";
export type FrozenTool={name:string;arguments:string;output:string;stage?:string};
export type ReplayVariant="compact"|"concise"|"effort";
/** Encode valid JSON once; keep malformed text verbatim and mark its type explicitly.
 * Tool results remain data, not instructions. Nothing is dropped or rounded. */
function structuredValue(raw:string):{encoding:"json"|"raw";value:unknown}{
 try{return {encoding:"json",value:JSON.parse(raw)};}catch{return {encoding:"raw",value:raw};}
}
export function frozenPacket(snapshot:unknown,calls:readonly FrozenTool[],compact=false):string{
 return JSON.stringify({snapshot,archived_tool_results:calls.map(c=>({name:c.name,arguments:structuredValue(c.arguments),stage:c.stage??"decision",output:structuredValue(compact?packToolEvidence(c.name,c.output):c.output)}))});
}
/** Reserve for both arms before submitting either. Use a common ceiling, not an optimistic cache hit. */
export function pairOutputCap(counts:readonly number[],budget:number,preferred:number,p:Pricing):number{
 if(counts.length!==2||counts.some(n=>!Number.isSafeInteger(n)||n<=0)||!Number.isFinite(budget)||budget<=0||budget>1||!Number.isSafeInteger(preferred)||preferred<1000||!Number.isFinite(p.output)||p.output<=0)return 0;
 const input=counts.reduce((s,n)=>s+worstCaseCallCost(n,0,p),0);
 const cap=Math.min(preferred,Math.floor((budget-input)*1e6/(2*p.output)));
 return cap>=1000&&counts.reduce((s,n)=>s+worstCaseCallCost(n,cap,p),0)<=budget+1e-10?cap:0;
}
export type ReplayArm={status:string;output:unknown;usage:Usage|null;elapsedMs:number;model:string|null};
const weights=(a:Analysis)=>new Map(a.decisions.map(d=>[d.symbol.toUpperCase(),d.target_weight]));
export function compareFrozenArms(control:ReplayArm,challenger:ReplayArm,p:Pricing){
 const summarize=(r:ReplayArm)=>{
  const parsed=analysisSchema.safeParse(r.output);
  const valid=r.status==="completed"&&parsed.success&&r.usage!==null;
  return {valid,model:r.model,status:r.status,usage:r.usage,costUsd:r.usage?costUsd(r.usage,p):null,elapsedMs:r.elapsedMs,errors:parsed.success?[]:parsed.error.issues.map(x=>x.path.join(".")+": "+x.message),analysis:valid&&parsed.success?parsed.data:null};
 };
 const c=summarize(control),h=summarize(challenger);
 const comparable=!!c.analysis&&!!h.analysis&&!!c.model&&c.model===h.model;
 let decisionDrift=null;
 if(comparable&&c.analysis&&h.analysis){
  const a=weights(c.analysis),b=weights(h.analysis),symbols=[...new Set([...a.keys(),...b.keys()])];
  decisionDrift={symbols: symbols.length,allocationL1:symbols.reduce((s,k)=>s+Math.abs((a.get(k)??0)-(b.get(k)??0)),0)+Math.abs(c.analysis.cash_target_weight-h.analysis.cash_target_weight),controlDecisions:c.analysis.decisions.length,challengerDecisions:h.analysis.decisions.length,controlSources:c.analysis.sources.length,challengerSources:h.analysis.sources.length,controlEvaluated:c.analysis.assets_evaluated.length,challengerEvaluated:h.analysis.assets_evaluated.length};
 }
 return {control:c,challenger:h,comparable,decisionDrift,limitation:"Frozen evidence, no tools or orders; allocation similarity and schema validity are not evidence of alpha or risk-engine approval."};
}
