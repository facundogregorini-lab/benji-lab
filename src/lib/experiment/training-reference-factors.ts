import "server-only";
import {randomUUID} from "node:crypto";
import {sql} from "@/lib/db";
import {researchSql} from "@/lib/db/research";
import {legacyResearchAdmission} from "@/lib/infra/neon-usage";
import {historicalMembersLong} from "./training-history";
import {referenceFactorStudy,FACTOR_PROTOCOL} from "./reference-factors";
import {COMBINED_PROTOCOL} from "./reference-ridge";
import {holm} from "../metrics/significance";
import type {FactorBar} from "./factor-backtest";
import type {Bar} from "../technical/indicators";
export async function runReferenceFactors(){
 const admission=await legacyResearchAdmission();if(!admission.allowed)return {status:"skipped",reason:admission.reason};
 const [ready]=await sql()<{ok:boolean}[]>`select coalesce((select enabled from training_settings where id),false) and not exists(select 1 from data_cache where key like 'lock:%' and expires_at>now()) and not exists(select 1 from job_runs where status='running' and started_at>now()-interval '20 minutes') as ok`;
 if(!ready?.ok)return {status:"skipped",reason:"Operational priority or paused"};
 const [existing]=await (await researchSql())<{n:number}[]>`select count(*)::int n from research.training_history_chunks where dataset='reference_factor_results' and chunk_key=${FACTOR_PROTOCOL}`;
 const [multi]=await (await researchSql())<{n:number}[]>`select count(*)::int n from research.training_history_chunks where dataset='reference_factor_results' and chunk_key in ('reference-price-factors-h5-v1','reference-price-factors-h20-v1')`;
 const [ml]=await (await researchSql())<{n:number}[]>`select count(*)::int n from research.training_history_chunks where dataset='reference_factor_results' and chunk_key in (${COMBINED_PROTOCOL+"-h5"},${COMBINED_PROTOCOL+"-h20"})`;
 if(existing.n&&multi.n===2&&ml.n===2)return {status:"unchanged"};
 const token=randomUUID(),lock=await sql()`insert into data_cache(key,value,source,expires_at) values('lock:training-lab',${sql().json({token})},'training-lock',now()+interval '10 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!lock.length)return {status:"skipped",reason:"Training running"};
 try{
 const [b]=await (await researchSql())<{payload:Bar[]}[]>`select payload from research.training_history_chunks where dataset='spy_daily_10y_v1'`;
 if(!b)throw Error("SPY calendar unavailable");
 const spy=b.payload.map(p=>({symbol:"SPY",date:p.t.slice(0,10),open:p.o,close:p.c,volume:p.v}));
 const bars:FactorBar[]=[];
 for(let y=2016;y<=2026;y++){
  const chunks=await (await researchSql())<{bars:FactorBar[]}[]>`select payload->'adjusted' bars from research.training_history_chunks where dataset='sp500_daily_10y_v2' and chunk_key like ${y+":%"} order by chunk_key`;
  if(chunks.length!==32)throw Error("Incomplete reference archive "+y);
  for(const c of chunks)for(const p of c.bars)bars.push(p);
 }
 const results=multi.n===2?[]:[5,20].map(h=>referenceFactorStudy(bars,spy,historicalMembersLong,"2017-02-01","2026-12-08",.8,h));
 const corrected=holm(results.flatMap(r=>r.factors.map(f=>f.p)));
 for(let i=0;i<results.length;i++){
  const result=results[i];result.factors.forEach((f,j)=>f.adjustedP=corrected[i*result.factors.length+j]);
  result.limitations.push("Holm correction across eight prespecified multi-session factor/horizon tests; earlier daily study remains a separate exploratory family.");
 }
 if(!existing.n)results.unshift(referenceFactorStudy(bars,spy,historicalMembersLong));
 if(ml.n!==2){
  const combined=[5,20].map(h=>referenceFactorStudy(bars,spy,historicalMembersLong,"2017-02-01","2026-12-08",.8,h,true));
  const adjusted=holm(combined.flatMap(r=>r.combined!.comparisons.map(c=>c.p)));
  for(let i=0;i<combined.length;i++){
   const r=combined[i];r.combined!.comparisons.forEach((c,j)=>Object.assign(c,{adjustedP:adjusted[3*i+j]}));
   r.limitations.push("Fixed expanding ridge, 504 training sessions approximated by whole non-overlapping cohorts; prediction precedes observation. Six new comparisons Holm adjusted. Previously examined historical period; exploratory only.");
  }
  results.push(...combined);
 }
 for(const result of results)await (await researchSql())`insert into research.training_history_chunks(dataset,chunk_key,source,payload,observations) values('reference_factor_results',${result.protocol},'Alpaca SIP and reconstructed membership; no AI',${sql().json(result as never)},${result.observations}) on conflict do nothing`;
 return {status:"completed",results:results.map(({daily,...r})=>r),aiCostUsd:0};
 }finally{await sql()`update data_cache set expires_at=now() where key='lock:training-lab' and value->>'token'=${token}`;}
}
