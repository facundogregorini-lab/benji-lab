import "server-only";
import {sql} from "@/lib/db";
import {env} from "@/lib/env";
import {getJson} from "@/lib/http";
import {companyFactsUrl} from "@/lib/integrations/sec/edgar";
import type {CompanyFacts,Sourced} from "@/lib/integrations/sec/fundamentals";
import {relativeDifference} from "./quality-controls";

type Archived={symbol:string;source:string;ttm?:Record<string,Sourced|null>;balance?:Record<string,Sourced|null>};
const days=(a:string,b:string)=>(Date.parse(a)-Date.parse(b))/86400000;
/** Independent direct-fact checks; do not reuse the ingestion extractor or silently bless derived TTM. */
function checkFact(cf:CompanyFacts,key:string,f:Sourced,cutoff:string){
 const unit=key==="epsDiluted"?"USD/shares":key==="sharesOutstanding"?"shares":"USD";
 const concept=f.concept.split(":").at(-1)!;
 const raw=cf.facts?.[f.concept.startsWith("dei:")?"dei":"us-gaap"]?.[concept]?.units?.[unit]??[];
 const exact=raw.filter(x=>x.filed===f.filed&&x.filed<=cutoff&&x.end===f.end&&Number.isFinite(x.val)&&(f.method==="annual"?!!x.start&&days(x.end,x.start)>=350&&days(x.end,x.start)<=380:!x.start));
 const status=f.filed>cutoff||f.end>cutoff?"future_data":f.method&&f.method!=="annual"?"derived_not_verified":!exact.length?"not_reproduced":exact.some(x=>relativeDifference(x.val,f.value))?"matched":"mismatch";
 return {field:key,concept,unit,periodEnd:f.end,filed:f.filed,archived:f.value,sourceValue:exact.length===1?exact[0].val:null,accessions:[...new Set(exact.map(x=>x.accn))].slice(0,3),status,stale:days(cutoff,f.end)>550};
}
export async function auditSourceSample(runIds:string[],date:string){
 if(!runIds.length)return {samples:[],coverage:"No successful run evidence",limit:2};
 const rows=await sql()< {run_id:string;cutoff:string;raw:string}[]>`select a.id run_id,a.input_snapshot->'data_cutoff'->>'fundamentals_filed_through' cutoff,t->>'output' raw from agent_runs a cross join lateral jsonb_array_elements(case when jsonb_typeof(a.tool_calls)='array' then a.tool_calls else '[]'::jsonb end) t where a.id=any(${runIds}::uuid[]) and t->>'name'='get_company_fundamentals' order by a.started_at desc`;
 const parsed: {run_id:string;cutoff:string;data:Archived}[]=[];
 for(const r of rows){try{const d=JSON.parse(r.raw) as Archived;if(r.cutoff&&r.cutoff<=date&&/^sec:companyfacts:CIK[0-9]{10}$/.test(d.source)&&d.symbol&&!parsed.some(p=>p.data.symbol===d.symbol))parsed.push({run_id:r.run_id,cutoff:r.cutoff,data:d});}catch{/* absent archived evidence */}}
 const selected=parsed.sort((a,b)=>Number(Object.values(b.data.ttm??{}).some(f=>f&&days(b.cutoff,f.end)>550))-Number(Object.values(a.data.ttm??{}).some(f=>f&&days(a.cutoff,f.end)>550))).slice(0,2);
 const samples=[];
 for(const r of selected){
  const url=companyFactsUrl(r.data.source.slice(-10));
  const ua=env().SEC_USER_AGENT;
  if(!ua){samples.push({symbol:r.data.symbol,runId:r.run_id,url,status:"unavailable",reason:"SEC not configured"});continue;}
  try{
   const cf=await getJson<CompanyFacts>(url,{headers:{"User-Agent":ua,Accept:"application/json"}},{timeoutMs:8000,retries:0});
   const fields=[...Object.entries(r.data.ttm??{}),...Object.entries(r.data.balance??{})].filter((x):x is [string,Sourced]=>x[1]!==null).filter(([k])=>["revenue","netIncome","epsDiluted","operatingCashFlow","capex","sharesOutstanding"].includes(k));
   samples.push({symbol:r.data.symbol,runId:r.run_id,cutoff:r.cutoff,url,checkedAt:new Date().toISOString(),status:"checked",fields:fields.map(([k,f])=>checkFact(cf,k,f,r.cutoff))});
  }catch{samples.push({symbol:r.data.symbol,runId:r.run_id,url,status:"unavailable",reason:"SEC read failed; no independent verification claimed"});}
 }
 return {samples,eligibleSymbols:parsed.length,limit:2,coverage:"Archived facts sampled against fresh SEC CompanyFacts; derived TTM, multiple share classes and all unsampled facts remain unverified."};
}
