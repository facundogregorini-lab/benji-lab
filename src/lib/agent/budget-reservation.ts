import "server-only";
import {randomUUID} from "node:crypto";
import {sql} from "@/lib/db";
import {WorkflowPending,fingerprint} from "./background";

/** Short admission lock shared with legacy paid consumers. Never hold it during model generation. */
export async function withBudgetAdmission<T>(fn:()=>Promise<T>):Promise<T>{
 const token=randomUUID(),key="lock:agent-analysis";
 const rows=await sql()`insert into data_cache(key,value,source,expires_at) values(${key},${sql().json({token})},'analysis-lock',now()+interval '2 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!rows.length)throw new WorkflowPending("budget_admission");
 try{return await fn();}finally{await sql()`update data_cache set expires_at=now() where key=${key} and value->>'token'=${token}`;}
}
export async function withAgentExecution<T>(agent:string,fn:()=>Promise<T>):Promise<T|{pending:true;stopReason:string}>{
 const token=randomUUID(),key="lock:agent-execution:"+agent;
 const rows=await sql()`insert into data_cache(key,value,source,expires_at) values(${key},${sql().json({token})},'analysis-lock',now()+interval '15 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!rows.length)return {pending:true,stopReason:"agent_busy"};
 try{return await fn();}finally{await sql()`update data_cache set expires_at=now() where key=${key} and value->>'token'=${token}`;}
}
const keyFor=(runId:string,step:string)=>"budget:agent:"+runId+":"+fingerprint(step);
/** Reservations remain counted even after an ambiguous provider failure. An exact response
 * id linked to ai_usage releases the reserve automatically, without double-counting. */
export async function reserveAgentRequest(runId:string,participantId:string,step:string,month:string,amount:number,available:()=>Promise<number>){
 if(!Number.isFinite(amount)||amount<0)throw Error("Invalid request reserve");
 await withBudgetAdmission(async()=>{
  const key=keyFor(runId,step);
  const [old]=await sql()<{value:{month:string;participantId:string;amount:number;responseId?:string}}[]>`select value from data_cache where key=${key} and source='ai-budget-reservation-v1'`;
  if(old){if(old.value.month!==month||old.value.participantId!==participantId||old.value.amount!==amount||old.value.responseId)throw Error("Reservation identity mismatch");return;}
  if(amount>await available())throw Error("Monthly budget insufficient before submission");
  await sql()`insert into data_cache(key,value,source,expires_at) values(${key},${sql().json({month,participantId,amount})},'ai-budget-reservation-v1','infinity'::timestamptz)`;
 });
}
export async function linkAgentReservation(runId:string,step:string,responseId:string){
 await sql()`update data_cache set value=value||${sql().json({responseId})}::jsonb where key=${keyFor(runId,step)} and source='ai-budget-reservation-v1' and (value->>'responseId' is null or value->>'responseId'=${responseId})`;
}

/** Explicit HTTP rejection with no accepted response ID: retain the audit row, release only its unused reservation. */
export async function releaseRejectedAgentReservation(runId:string,step:string){
 await sql()`update data_cache set source='ai-budget-rejected-v1' where key=${keyFor(runId,step)} and source='ai-budget-reservation-v1' and value->>'responseId' is null`;
}
