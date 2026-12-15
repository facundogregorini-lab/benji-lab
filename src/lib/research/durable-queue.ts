import type postgres from "postgres";
import {randomUUID} from "node:crypto";
import {digest,hypothesisId,validatePlan,planNext,runResearch,type Dataset,type Plan,type Hypothesis} from "./research-protocol";
type Sql=ReturnType<typeof postgres>;
// Explicitly verified research connection only. Never pass production credentials.
export async function assertLabTarget(sql:Sql){
 const [r]=await sql<{ok:boolean}[]>`select exists(select 1 from research.identity where singleton and project_id='proud-mode-49586991' and source_project_id='wild-dawn-17467669' and schema_version=1) and to_regclass('public.orders') is null and to_regclass('public.participants') is null as ok`;
 if(!r?.ok)throw Error("Unexpected research target");
}
export async function enqueueFamily(sql:Sql,d:Dataset,p:Plan,proposals?:readonly Hypothesis[]){
 validatePlan(p,d);
 const hypotheses=planNext([],p.maxCandidates,proposals);
 if(!hypotheses.length)throw Error("Empty family");
 const manifest={protocol:"durable-research-v1",symbol:d.symbol,source:d.source,datasetHash:d.sha256,plan:p,hypotheses:hypotheses.map(h=>({id:hypothesisId(h.strategy),...h}))};
 const id=digest(manifest);
 await assertLabTarget(sql);
 await sql.begin(async tx=>{
  await tx`insert into research.lab_families(id,dataset_hash,manifest) values(${id},${d.sha256},${sql.json(manifest as never)}) on conflict do nothing`;
  for(const h of manifest.hypotheses){
   const jobId=digest({id,h:h.id});
   await tx`insert into research.lab_jobs(id,family_id,dataset_hash,hypothesis_id,spec) values(${jobId},${id},${d.sha256},${h.id},${sql.json({plan:p,hypothesis:{strategy:h.strategy,reason:h.reason}} as never)}) on conflict do nothing`;
  }
 });
 return {familyId:id,jobs:hypotheses.length};
}
type Job={id:string;family_id:string;spec:{plan:Plan;hypothesis:Hypothesis};attempts:number};
export async function processNext(sql:Sql,d:Dataset){
 await assertLabTarget(sql);
 const token=randomUUID();
 await sql`update research.lab_jobs set status='failed',error='Lease exhausted',finished_at=now() where dataset_hash=${d.sha256} and status='running' and lease_until<now() and attempts>=3`;
 const [job]=await sql<Job[]>`with next as (select id from research.lab_jobs where dataset_hash=${d.sha256} and attempts<3 and (status='queued' or (status='running' and lease_until<now())) order by created_at,id for update skip locked limit 1) update research.lab_jobs j set status='running',lease_token=${token},lease_until=now()+interval '5 minutes',attempts=j.attempts+1 from next where j.id=next.id returning j.id,j.family_id,j.spec,j.attempts`;
 if(!job)return {status:"empty" as const};
 try{
  const report=runResearch(d,job.spec.plan,[],[job.spec.hypothesis]);
  const result=report.results[0];if(!result||result.status!=="completed")throw Error(result?.status==="failed"?result.error:"No result");
  const rows=await sql`update research.lab_jobs set status='completed',result=${sql.json({result,controls:report.controls} as never)},finished_at=now(),lease_token=null,lease_until=null where id=${job.id} and lease_token=${token} and status='running' and lease_until>=now() returning id`;
  if(!rows.length)throw Error("Lease lost");
  return {status:"completed" as const,id:job.id,aiCostUsd:0};
 }catch(e){
  await sql`update research.lab_jobs set status='failed',error=${String(e).slice(0,400)},finished_at=now(),lease_token=null,lease_until=null where id=${job.id} and lease_token=${token} and status='running'`;
  return {status:"failed" as const,id:job.id};
 }
}
export async function summarizeFamily(sql:Sql,id:string){
 await assertLabTarget(sql);
 const [family]=await sql<{manifest:unknown}[]>`select manifest from research.lab_families where id=${id}`;
 if(!family)throw Error("Missing family");
 const rows=await sql<{hypothesis_id:string;status:string;result:{result:{p:number|null;excess:number;stressExcess:number;validation:{drawdownPct:number}};controls:{drawdownPct:number}[]}|null;error:string|null}[]>`select hypothesis_id,status,result,error from research.lab_jobs where family_id=${id} order by hypothesis_id`;
 if(rows.some(r=>r.status==="queued"||r.status==="running"))return {status:"pending" as const,finished:rows.filter(r=>r.status==="completed"||r.status==="failed").length,total:rows.length};
 // Bonferroni counts the full preregistered family, including failures. Not independent evidence.
 const evidence=rows.map(r=>({id:r.hypothesis_id,status:r.status,pAdjusted:r.result?.result.p!=null?Math.min(1,r.result.result.p*rows.length):null,excess:r.result?.result.excess??null,stressExcess:r.result?.result.stressExcess??null,riskOk:r.result? r.result.result.validation.drawdownPct<=r.result.controls[1].drawdownPct:false,error:r.error}));
 const summary={status:"exploratory" as const,familyId:id,evidence,promotionAllowed:false as const};
 await sql`insert into research.lab_findings(id,family_id,evidence) values(${digest(summary)},${id},${sql.json(summary as never)}) on conflict do nothing`;
 return summary;
}
