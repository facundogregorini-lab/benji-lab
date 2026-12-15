import "server-only";
import {unstable_cache} from "next/cache";
import {env} from "@/lib/env";
import {RESEARCH_PROJECT_ID} from "@/lib/db/research-policy";
import {classifyNeonUsage,parseProjectUsage,type NeonUsage} from "./neon-policy";
async function fetchUsage(projectId:string):Promise<NeonUsage|null>{
 const key=env().NEON_USAGE_API_KEY;
 if(!key||!/^[-a-z0-9]{1,60}$/.test(projectId))return null;
 try{
  const res=await fetch("https://console.neon.tech/api/v2/projects/"+encodeURIComponent(projectId),{headers:{Authorization:"Bearer "+key,Accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(5000)});
  if(!res.ok)return null;
  return parseProjectUsage(await res.json(),projectId);
 }catch{return null;}
}
const readUsage=unstable_cache(fetchUsage,["neon-project-quota-v3"],{revalidate:900});
export async function neonInfrastructure(projectId=env().NEON_PRODUCTION_PROJECT_ID,fresh=false){
 const usage=projectId&&env().NEON_USAGE_API_KEY?await (fresh?fetchUsage:readUsage)(projectId):null;
 return {usage,...classifyNeonUsage(usage)};
}
export async function historicalAdmission(){
 // The production DB is never a fallback for expensive historical work.
 const production=await neonInfrastructure();
 if(!production.allowHistorical)return {allowed:false,reason:"Neon: historical work paused ("+production.level+")"};
 if(env().BENJI_HISTORICAL_ON_PRODUCTION!=="true")return {allowed:false,reason:"Historical workload isolated from production"};
 return {allowed:true,reason:"Verified headroom"};
}

/** Legacy decade jobs remain opt-in and may only access Research. Never enable the old production flag. */
export async function legacyResearchAdmission(){
 if(process.env.BENJI_LEGACY_RESEARCH_ENABLED!=="true")return {allowed:false,reason:"Legacy bulk research disabled; use bounded isolated experiments"};
 const [production,research]=await Promise.all([neonInfrastructure(env().NEON_PRODUCTION_PROJECT_ID,true),neonInfrastructure(RESEARCH_PROJECT_ID,true)]);
 if(!production.allowHistorical||!research.allowHistorical)return {allowed:false,reason:"Neon headroom unverified or insufficient"};
 return {allowed:true,reason:"Verified research headroom"};
}
