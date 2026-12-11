import "server-only";
import {randomUUID} from "node:crypto";
import {sql} from "@/lib/db";
import {historicalMembersLong} from "./training-history";
import {referenceFactorStudy,FACTOR_PROTOCOL} from "./reference-factors";
import type {FactorBar} from "./factor-backtest";
import type {Bar} from "../technical/indicators";
export async function runReferenceFactors(){
 const [ready]=await sql()<{ok:boolean}[]>`select coalesce((select enabled from training_settings where id),false) and not exists(select 1 from data_cache where key like 'lock:%' and expires_at>now()) and not exists(select 1 from job_runs where status='running' and started_at>now()-interval '20 minutes') as ok`;
 if(!ready?.ok)return {status:"skipped",reason:"Operational priority or paused"};
 const [existing]=await sql()<{n:number}[]>`select count(*)::int n from training_history_chunks where dataset='reference_factor_results' and chunk_key=${FACTOR_PROTOCOL}`;
 if(existing.n)return {status:"unchanged"};
 const token=randomUUID(),lock=await sql()`insert into data_cache(key,value,source,expires_at) values('lock:training-lab',${sql().json({token})},'training-lock',now()+interval '10 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!lock.length)return {status:"skipped",reason:"Training running"};
 try{
 const [b]=await sql()<{payload:Bar[]}[]>`select payload from training_history_chunks where dataset='spy_daily_10y_v1'`;
 if(!b)throw Error("SPY calendar unavailable");
 const spy=b.payload.map(p=>({symbol:"SPY",date:p.t.slice(0,10),open:p.o,close:p.c,volume:p.v}));
 const bars:FactorBar[]=[];
 for(let y=2016;y<=2026;y++){
  const chunks=await sql()<{bars:FactorBar[]}[]>`select payload->'adjusted' bars from training_history_chunks where dataset='sp500_daily_10y_v2' and chunk_key like ${y+":%"} order by chunk_key`;
  if(chunks.length!==32)throw Error("Incomplete reference archive "+y);
  for(const c of chunks)for(const p of c.bars)bars.push(p);
 }
 const result=referenceFactorStudy(bars,spy,historicalMembersLong);
 await sql()`insert into training_history_chunks(dataset,chunk_key,source,payload,observations) values('reference_factor_results',${FACTOR_PROTOCOL},'Alpaca SIP and reconstructed membership; no AI',${sql().json(result as never)},${result.observations}) on conflict do nothing`;
 const {daily,...summary}=result;return {status:"completed",...summary,aiCostUsd:0};
 }finally{await sql()`update data_cache set expires_at=now() where key='lock:training-lab' and value->>'token'=${token}`;}
}
