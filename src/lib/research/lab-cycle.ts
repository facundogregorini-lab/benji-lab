import type postgres from "postgres";
import {enqueueFamily,processNext,summarizeFamily,assertLabTarget} from "./durable-queue";
import {validatePlan,type Dataset,type Plan,type Hypothesis} from "./research-protocol";
type Sql=ReturnType<typeof postgres>;
type Options={maxJobs:number;maxRounds:number;resumeFamily?:string;modelPlanner?:(familyId:string)=>Promise<readonly Hypothesis[]>;deadline:number};
// Bounded manual invocation. No timer, cron, broker access, or unbounded model loop.
export async function runLabCycle(sql:Sql,d:Dataset,p:Plan,o:Options){
 validatePlan(p,d);
 if(!Number.isInteger(o.maxJobs)||o.maxJobs<1||o.maxJobs>100||!Number.isInteger(o.maxRounds)||o.maxRounds<1||o.maxRounds>3||!Number.isFinite(o.deadline)||o.deadline<=Date.now()||o.deadline>Date.now()+600000)throw Error("Invalid cycle limits");
 await assertLabTarget(sql);
 let jobs=0,rounds=0,familyId=o.resumeFamily??null;
 const summaries:unknown[]=[];
 if(familyId){
  const [r]=await sql<{ok:boolean}[]>`select exists(select 1 from research.lab_families where id=${familyId} and dataset_hash=${d.sha256} and manifest->>'symbol'=${d.symbol} and manifest->'plan'=${sql.json(p as never)}::jsonb) ok`;
  if(!r?.ok)throw Error("Resume family does not match dataset and plan");
 }else{
  // Resume an unfinished matching family instead of creating another one.
  const [r]=await sql<{id:string}[]>`select f.id from research.lab_families f where f.dataset_hash=${d.sha256} and f.manifest->>'symbol'=${d.symbol} and f.manifest->'plan'=${sql.json(p as never)}::jsonb and exists(select 1 from research.lab_jobs j where j.family_id=f.id and j.status in ('queued','running')) order by f.registered_at limit 1`;
  familyId=r?.id??(await enqueueFamily(sql,d,p)).familyId;
 }
 while(familyId&&rounds<o.maxRounds&&jobs<o.maxJobs&&Date.now()+10000<o.deadline){
  while(jobs<o.maxJobs&&Date.now()+10000<o.deadline){
   const next=await processNext(sql,d,familyId);
   if(next.status==="empty")break;
   jobs++;
  }
  const summary=await summarizeFamily(sql,familyId);
  summaries.push(summary);
  if(summary.status==="pending")return {status:"pending",familyId,jobs,rounds,summaries,promotionAllowed:false};
  rounds++;
  if(rounds>=o.maxRounds||jobs>=o.maxJobs||Date.now()+180000>=o.deadline)return {status:"bounded_complete",familyId,jobs,rounds,summaries,promotionAllowed:false};
  // Paid provider adapter is optional, separately gated and budgeted.
  const proposals:readonly Hypothesis[]|undefined=o.modelPlanner?await o.modelPlanner(familyId):undefined;
  familyId=(await enqueueFamily(sql,d,p,proposals?.length?proposals:undefined)).familyId;
 }
 return {status:familyId?"bounded_complete":"catalog_exhausted",familyId,jobs,rounds,summaries,promotionAllowed:false};
}
