import {createHash} from "node:crypto";
export type ResearchRequest={name:string;arguments_json:string};
export type ResearchPlan={requests:ResearchRequest[]};
export type StoredResearchPlan={key:string;plan:ResearchPlan};
export const RESEARCH_PLAN_JOURNAL_KEY="research:reusable-plan-v1";
export const RESEARCH_SELECTION_KEY="research:reuse-selection-v1";
function canonical(v:unknown):unknown {
 if(Array.isArray(v))return v.map(canonical);
 if(v&&typeof v==="object")return Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,canonical(x)]));
 return v;
}
/** Ignore only operational remaining budget and the news clock. The caller separately rejects new news and stale attempts. */
export function researchPlanKey(input:string,policy:unknown):string|null {
 try {
  const start=input.indexOf("\n");
  if(start<0)return null;
  const snapshot=JSON.parse(input.slice(start+1));
  if(!snapshot||typeof snapshot!=="object"||Array.isArray(snapshot)||typeof snapshot.data_cutoff?.news_until!=="string")return null;
  delete snapshot.budget;delete snapshot.data_cutoff.news_until;
  return createHash("sha256").update(JSON.stringify(canonical({prefix:input.slice(0,start),snapshot,policy}))).digest("hex");
 }catch{return null;}
}
export function parseResearchPlan(value:unknown,allowed:readonly string[],limit:number):ResearchPlan|null {
 if(!value||typeof value!=="object"||!("requests" in value)||!Array.isArray(value.requests)||!value.requests.length||value.requests.length>limit)return null;
 const requests:ResearchRequest[]=[];
 for(const r of value.requests){
  if(!r||typeof r.name!=="string"||!allowed.includes(r.name)||typeof r.arguments_json!=="string"||r.arguments_json.length>2000)return null;
  try {const v=JSON.parse(r.arguments_json);if(!v||typeof v!=="object"||Array.isArray(v))return null;}catch{return null;}
  requests.push({name:r.name,arguments_json:r.arguments_json});
 }
 return {requests};
}
export function withinRetryWindow(previous:string,current:string):boolean {
 const delta=Date.parse(current)-Date.parse(previous);
 return Number.isFinite(delta)&&delta>=0&&delta<=2*60*60*1000;
}
