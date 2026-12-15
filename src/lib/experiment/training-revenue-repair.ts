import "server-only";
import {randomUUID} from "node:crypto";
import {sql} from "@/lib/db";
import {researchSql} from "@/lib/db/research";
import {legacyResearchAdmission} from "@/lib/infra/neon-usage";
import {fetchCompanyFacts,companyFactsUrl} from "@/lib/integrations/sec/edgar";
import {addDays} from "../calendar/time";
import {recoverRevenueGrowth} from "./revenue-history-repair";
const DATASET="sp500_sec_revenue_repair_v2";
async function ready(){
 const [r]=await sql()<{ready:boolean}[]>`select coalesce((select enabled from training_settings where id),false) and not exists(select 1 from data_cache where key like 'lock:%' and key<>'lock:training-lab' and expires_at>now()) and not exists(select 1 from job_runs where status='running' and started_at>now()-interval '20 minutes') as ready`;return !!r?.ready;
}
export async function runRevenueRepair(max=160){
 const admission=await legacyResearchAdmission();if(!admission.allowed)return {status:"skipped",reason:admission.reason};
 if(!Number.isInteger(max)||max<1||max>240)throw Error("Invalid task limit");
 if(!await ready())return {status:"skipped",reason:"Operational priority or paused"};
 const token=randomUUID(),lock=await sql()`insert into data_cache(key,value,source,expires_at) values('lock:training-lab',${sql().json({token})},'training-lock',now()+interval '10 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!lock.length)return {status:"skipped",reason:"Training running"};
 try{
  await (await researchSql())`insert into research.training_history_tasks(dataset,chunk_key,status) select ${DATASET},chunk_key,'pending' from research.training_history_chunks where dataset='sp500_sec_pit_10y_v1' and exists(select 1 from jsonb_array_elements(payload->'frames') f where f->>'latestFiled' is not null and f->'derived'->>'revenueGrowthYoY' is null and f->>'signalDate' between '2017-01-01' and '2019-12-31') on conflict do nothing`;
  const tasks=await (await researchSql())<{chunk_key:string;dates:string[]}[]>`select t.chunk_key,array(select f->>'signalDate' from jsonb_array_elements(c.payload->'frames') f where f->>'latestFiled' is not null and f->'derived'->>'revenueGrowthYoY' is null and f->>'signalDate' between '2017-01-01' and '2019-12-31') dates from research.training_history_tasks t join research.training_history_chunks c on c.dataset='sp500_sec_pit_10y_v1' and c.chunk_key=t.chunk_key where t.dataset=${DATASET} and t.status not in ('completed','unavailable') and t.attempts<3 order by t.attempts,t.chunk_key limit ${max}`;
  const started=Date.now();
  for(let i=0;i<tasks.length;i+=8){
   if(Date.now()-started>200000||!await ready())break;
   await Promise.all(tasks.slice(i,i+8).map(async t=>{
    try{
     const cf=await fetchCompanyFacts(t.chunk_key);if(String(cf.cik).padStart(10,"0")!==t.chunk_key)throw Error("CIK mismatch");
     const dates=[...new Set([...t.dates,"2016-12-07"])];
     const recovered=dates.flatMap(signalDate=>{const f=recoverRevenueGrowth(cf,addDays(signalDate,-1));return f?[{signalDate,...f}]:[];});
     await (await researchSql()).begin(async tx=>{
      await tx`insert into research.training_history_chunks(dataset,chunk_key,source,payload,observations) values(${DATASET},${t.chunk_key},${companyFactsUrl(t.chunk_key)},${sql().json({cik:t.chunk_key,requested:dates.length,recovered} as never)},${recovered.length}) on conflict do nothing`;
      await tx`update research.training_history_tasks set status='completed',attempts=attempts+1,error=null,updated_at=now() where dataset=${DATASET} and chunk_key=${t.chunk_key}`;
     });
    }catch(e){await (await researchSql())`update research.training_history_tasks set status='failed',attempts=attempts+1,error=${String(e).slice(0,300)},updated_at=now() where dataset=${DATASET} and chunk_key=${t.chunk_key}`;}
   }));
  }
  const progress=await (await researchSql())`select status,count(*)::int as chunks from research.training_history_tasks where dataset=${DATASET} group by status`;
  return {status:"finished",progress,aiCostUsd:0};
 }finally{await sql()`update data_cache set expires_at=now() where key='lock:training-lab' and value->>'token'=${token}`;}
}
