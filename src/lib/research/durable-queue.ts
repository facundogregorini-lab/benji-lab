import type postgres from "postgres";
import {randomUUID} from "node:crypto";
import {digest,hypothesisId,validatePlan,planNext,runResearch,type Dataset,type Plan,type Hypothesis,freezeCandidate,evaluateFrozen,type Frozen} from "./research-protocol";
type Sql=ReturnType<typeof postgres>;
// Explicitly verified research connection only. Never pass production credentials.
export async function assertLabTarget(sql:Sql){
 const [r]=await sql<{ok:boolean}[]>`select exists(select 1 from research.identity where singleton and project_id='proud-mode-49586991' and source_project_id='wild-dawn-17467669' and schema_version=1) and to_regclass('public.orders') is null and to_regclass('public.participants') is null as ok`;
 if(!r?.ok)throw Error("Unexpected research target");
}
export async function assertApprovedDataset(sql:Sql,d:Dataset){
 const [r]=await sql<{ok:boolean}[]>`select exists(select 1 from research.lab_data_manifests m join research.dataset_inventory i on i.dataset=m.inventory_dataset where m.dataset_hash=${d.sha256} and m.symbol=${d.symbol} and m.source=${d.source} and i.status='verified' and m.calendar_hash=${digest(d.expectedSessions)}) or exists(select 1 from research.lab_direct_archives a where a.dataset_hash=${d.sha256} and a.symbol=${d.symbol} and a.source=${d.source} and a.calendar_hash=${digest(d.expectedSessions)} and a.status='validated_exploratory') ok`;
 if(!r?.ok)throw Error("Exact local data manifest has not been approved");
}
export async function enqueueFamily(sql:Sql,d:Dataset,p:Plan,proposals?:readonly Hypothesis[]){
 validatePlan(p,d);
 await assertLabTarget(sql);
 await assertApprovedDataset(sql,d);
 return sql.begin(async tx=>{
  // Single research-only admission lock: prevent duplicate hypotheses across families.
  await tx`select pg_advisory_xact_lock(1728409123)`;
  const prior=await tx<{hypothesis_id:string}[]>`select j.hypothesis_id from research.lab_jobs j join research.lab_families f on f.id=j.family_id where f.dataset_hash=${d.sha256} and f.manifest->>'symbol'=${d.symbol} and f.manifest->'plan'=${sql.json(p as never)}::jsonb limit 501`;
  if(prior.length>=500)throw Error("Research history cap; manual review required");
  const hypotheses=planNext(prior.map(r=>r.hypothesis_id),Math.min(p.maxCandidates,500-prior.length),proposals);
  if(!hypotheses.length)return {familyId:null,jobs:0};
  const manifest={protocol:"durable-research-v1",symbol:d.symbol,source:d.source,datasetHash:d.sha256,plan:p,hypotheses:hypotheses.map(h=>({id:hypothesisId(h.strategy),...h}))};
  const id=digest(manifest);
  await tx`insert into research.lab_families(id,dataset_hash,manifest) values(${id},${d.sha256},${sql.json(manifest as never)}) on conflict do nothing`;
  for(const h of manifest.hypotheses){
   const jobId=digest({id,h:h.id});
   await tx`insert into research.lab_jobs(id,family_id,dataset_hash,hypothesis_id,spec) values(${jobId},${id},${d.sha256},${h.id},${sql.json({plan:p,hypothesis:{strategy:h.strategy,reason:h.reason}} as never)}) on conflict do nothing`;
  }
  return {familyId:id,jobs:hypotheses.length};
 });
}
type Job={id:string;family_id:string;spec:{plan:Plan;hypothesis:Hypothesis};attempts:number};
export async function processNext(sql:Sql,d:Dataset,familyId?:string){
 await assertLabTarget(sql);
 await assertApprovedDataset(sql,d);
 const token=randomUUID();
 await sql`update research.lab_jobs set status='failed',error='Lease exhausted',finished_at=now() where dataset_hash=${d.sha256} and (${familyId??null}::text is null or family_id=${familyId??null}) and status='running' and lease_until<now() and attempts>=3`;
 const [job]=await sql<Job[]>`with next as (select id from research.lab_jobs where dataset_hash=${d.sha256} and (${familyId??null}::text is null or family_id=${familyId??null}) and attempts<3 and (status='queued' or (status='running' and lease_until<now())) order by created_at,id for update skip locked limit 1) update research.lab_jobs j set status='running',lease_token=${token},lease_until=now()+interval '5 minutes',attempts=j.attempts+1 from next where j.id=next.id returning j.id,j.family_id,j.spec,j.attempts`;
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
 // Count all hypotheses across families on this same data and plan, not only this batch.
 const [scope]=await sql<{n:number}[]>`select count(*)::int n from research.lab_jobs j join research.lab_families f on f.id=j.family_id join research.lab_families base on base.id=${id} where f.dataset_hash=base.dataset_hash and f.manifest->>'symbol'=base.manifest->>'symbol' and f.manifest->'plan'=base.manifest->'plan'`;
 const trials=Math.max(rows.length,scope?.n??0);
 const evidence=rows.map(r=>({id:r.hypothesis_id,status:r.status,pAdjusted:r.result?.result.p!=null?Math.min(1,r.result.result.p*trials):null,excess:r.result?.result.excess??null,stressExcess:r.result?.result.stressExcess??null,riskOk:r.result? r.result.result.validation.drawdownPct<=r.result.controls[1].drawdownPct:false,error:r.error}));
 const summary={status:"exploratory" as const,familyId:id,trials,evidence,promotionAllowed:false as const};
 await sql`insert into research.lab_findings(id,family_id,evidence) values(${digest(summary)},${id},${sql.json(summary as never)}) on conflict do nothing`;
 return summary;
}

export async function registerDurableShadow(sql:Sql,familyId:string,hypothesisIdValue:string,sessions:string[]){
 const summary=await summarizeFamily(sql,familyId);
 if(summary.status!=="exploratory")throw Error("Family incomplete");
 const evidence=summary.evidence.find(x=>x.id===hypothesisIdValue);
 if(!evidence||evidence.status!=="completed"||evidence.pAdjusted===null||evidence.pAdjusted>=.05||!evidence.riskOk||(evidence.excess??0)<=0||(evidence.stressExcess??0)<=0)throw Error("Not eligible for prospective evaluation");
 const [job]=await sql<{spec:Job["spec"];symbol:string;registered:string}[]>`select j.spec,f.manifest->>'symbol' symbol,now()::text registered from research.lab_jobs j join research.lab_families f on f.id=j.family_id where j.family_id=${familyId} and j.hypothesis_id=${hypothesisIdValue}`;
 if(!job)throw Error("Missing candidate");
 const f=freezeCandidate(job.symbol,job.spec.hypothesis.strategy,job.spec.plan.stressBps,sessions,new Date(job.registered));
 const rows=await sql`insert into research.lab_shadow(id,family_id,spec) select ${f.id},${familyId},${sql.json(f as never)} where now() at time zone 'UTC' < ${f.start}::date on conflict do nothing returning id`;
 if(!rows.length)throw Error("Registration not accepted");
 return {id:f.id,start:f.start,end:f.end,promotionAllowed:false as const};
}
export async function reviewDurableShadow(sql:Sql,id:string,d:Dataset){
 await assertLabTarget(sql);
 await assertApprovedDataset(sql,d);
 const [r]=await sql<{spec:Frozen;registered_at:string;review:unknown}[]>`select spec,registered_at::text,review from research.lab_shadow where id=${id}`;
 if(!r)throw Error("Missing shadow");
 if(r.review)return {status:"already_reviewed" as const,review:r.review};
 const s=r.spec;
 // JSONB does not preserve JS object order. Recreate the exact registration payload.
 const strategy=s.strategy.kind==="buy_hold"?{kind:s.strategy.kind}:s.strategy.kind==="trend"||s.strategy.kind==="momentum"?{kind:s.strategy.kind,lookback:s.strategy.lookback}:{kind:s.strategy.kind,lookback:s.strategy.lookback,entryPct:s.strategy.entryPct};
 const f:Frozen={protocol:s.protocol,symbol:s.symbol,strategy,costBps:s.costBps,start:s.start,end:s.end,registeredAt:s.registeredAt,expectedSessions:s.expectedSessions,id:s.id};
 if(f.id!==id||new Date(r.registered_at).toISOString().slice(0,10)>=f.start||new Date().toISOString().slice(0,10)<=f.end)throw Error("Invalid registration or evaluation not yet ended");
 const result=evaluateFrozen(d,f);
 if(result.status==="review_only")await sql`update research.lab_shadow set review=${sql.json({result,dataHash:d.sha256} as never)},reviewed_at=now() where id=${id} and review is null`;
 return result;
}
