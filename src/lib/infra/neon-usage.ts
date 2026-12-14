import "server-only";
import {unstable_cache} from "next/cache";
import {env} from "@/lib/env";
import {classifyNeonUsage,type NeonUsage} from "./neon-policy";
const readUsage=unstable_cache(async(projectId:string):Promise<NeonUsage|null>=>{
 const key=env().NEON_USAGE_API_KEY;
 if(!key||!/^[-a-z0-9]{1,60}$/.test(projectId))return null;
 try{
  const res=await fetch("https://console.neon.tech/api/v2/projects/"+encodeURIComponent(projectId),{headers:{Authorization:"Bearer "+key,Accept:"application/json"},signal:AbortSignal.timeout(5000)});
  if(!res.ok)return null;
  const body=await res.json() as {project?:{id?:string;data_transfer_bytes?:number;compute_time_seconds?:number;consumption_period_end?:string}};
  const p=body.project;
  if(p?.id!==projectId||typeof p.data_transfer_bytes!=="number"||typeof p.compute_time_seconds!=="number"||!p.consumption_period_end)return null;
  return {transferBytes:p.data_transfer_bytes,computeSeconds:p.compute_time_seconds,periodEnd:p.consumption_period_end,observedAt:new Date().toISOString()};
 }catch{return null;}
},["neon-project-quota-v1"],{revalidate:900});
export async function neonInfrastructure(){
 const projectId=env().NEON_PRODUCTION_PROJECT_ID;
 const usage=projectId&&env().NEON_USAGE_API_KEY?await readUsage(projectId):null;
 return {usage,...classifyNeonUsage(usage)};
}
export async function historicalAdmission(){
 // The production DB is never a fallback for expensive historical work.
 const production=await neonInfrastructure();
 if(!production.allowHistorical)return {allowed:false,reason:"Neon: historical work paused ("+production.level+")"};
 if(env().BENJI_HISTORICAL_ON_PRODUCTION!=="true")return {allowed:false,reason:"Historical workload isolated from production"};
 return {allowed:true,reason:"Verified headroom"};
}
