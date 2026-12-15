import "server-only";
import {sql} from "@/lib/db";
import {researchSql} from "@/lib/db/research";
import {legacyResearchAdmission} from "@/lib/infra/neon-usage";
import {randomUUID} from "node:crypto";
import {johnVariantStudy} from "./john-variants";
import type {Bar} from "../technical/indicators";
export async function runJohnVariantStudy(){
 const admission=await legacyResearchAdmission();if(!admission.allowed)return {status:"skipped",reason:admission.reason};
 const [s]=await sql()<{ready:boolean}[]>`select coalesce((select enabled from training_settings where id),false) and not exists(select 1 from data_cache where key like 'lock:%' and expires_at>now()) and not exists(select 1 from job_runs where status='running' and started_at>now()-interval '20 minutes') as ready`;
 if(!s?.ready)return {status:"skipped",reason:"Operational priority or paused"};
 const token=randomUUID(),lock=await sql()`insert into data_cache(key,value,source,expires_at) values('lock:training-lab',${sql().json({token})},'training-lock',now()+interval '10 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!lock.length)return {status:"skipped",reason:"Training running"};
 try{
  const [r]=await (await researchSql())<{payload:Bar[]}[]>`select payload from research.training_history_chunks where dataset='spy_daily_10y_v1'`;
  if(!r||r.payload.length<2700)throw Error("Missing complete decade cache");
  const result=johnVariantStudy(r.payload);
  const original=result.variants[0].full;
  const [baseline]=await sql()<{returnPct:number;transactions:number}[]>`select (result->'metrics'->'technical'->>'returnPct')::float8 as "returnPct",(result->'metrics'->'technical'->>'transactions')::int as transactions from training_runs where protocol='john-fixed-rule-10y-v1' and status='completed' limit 1`;
  if(!baseline||Math.abs(baseline.returnPct-original.returnPct)>1e-6||baseline.transactions!==original.transactions)throw Error("Original baseline parity failed");
  await sql().begin(async tx=>{
   const [run]=await tx<{id:string}[]>`insert into training_runs(kind,protocol,data_cutoff,status,finished_at,result,ai_cost_usd) values('john_daily','john-gate-ablations-10y-v1','2026-12-10','completed',now(),${sql().json(result as never)},0) on conflict(kind,protocol,data_cutoff) do nothing returning id`;
   if(run)await tx`insert into training_learnings(run_id,finding,evidence) values(${run.id},'John: diagnóstico de filtros y variantes exploratorias; no promover sin validación independiente',${sql().json(result as never)}) on conflict do nothing`;
  });
  return {status:"completed",sessions:result.sessions,original,gateStats:result.gateStats,variants:result.variants.map(v=>({id:v.id,full:v.full,validation:v.validation,observed:v.observed})),aiCostUsd:0};
 }finally{await sql()`update data_cache set expires_at=now() where key='lock:training-lab' and value->>'token'=${token}`;}
}
