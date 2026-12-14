import {NextResponse} from "next/server";
import OpenAI from "openai";
import {env} from "@/lib/env";
import {archivedRun,countFrozenPair} from "@/lib/agent/frozen-preflight";
import {researchStatus} from "@/lib/research/status";
import {neonInfrastructure} from "@/lib/infra/neon-usage";
import {PRODUCTION_PROJECT_ID,RESEARCH_PROJECT_ID} from "@/lib/db/research-policy";
// Only SSO-protected Preview; read-only counters, no credentials or business records.
export const dynamic="force-dynamic";
export const maxDuration=120;
export async function GET(request:Request){
 if(process.env.VERCEL_ENV!=="preview")return NextResponse.json({error:"not found"},{status:404});
 // Fixed SSO-protected preview diagnostics, aggregate counts only. No generation or DB writes.
 if(new URL(request.url).searchParams.get("probe")==="lean-preflight"){
  const key=env().OPENAI_API_KEY;if(!key)return NextResponse.json({status:"blocked",reason:"API unavailable in preview"},{status:503,headers:{"Cache-Control":"no-store"}});
  const client=new OpenAI({apiKey:key,maxRetries:0,timeout:20000});
  const cases=[{agent:"Buffy",id:"5ea4999c-9c7e-486d-9be7-33d94920380d"},{agent:"Cliff",id:"21e840ac-34d4-4fad-8b03-8a66e2ad738a"},{agent:"Buffy",id:"36ffd7b4-b8a1-49dd-b0c5-2c4cca8efe99"},{agent:"Cliff",id:"b6bafbeb-b92b-4a6f-bd5d-606b3d066f27"}];
  const results=await Promise.all(cases.map(async c=>{try{
   const run=await archivedRun(c.id),p=await countFrozenPair(client,run,"compact",1,12000);
   return {agent:c.agent,date:run.trading_date,model:run.model,counts:p.counts,cap:p.cap,reserve:p.reserve,chars:p.chars,eligible:p.cap>0};
  }catch{return {agent:c.agent,status:"blocked"};}}));
  return NextResponse.json({status:"count-only",generationRequests:0,budgetPerPair:1,results},{headers:{"Cache-Control":"no-store"}});
 }
 const [status,production,research]=await Promise.all([researchStatus(),neonInfrastructure(PRODUCTION_PROJECT_ID,true),neonInfrastructure(RESEARCH_PROJECT_ID,true)]);
 return NextResponse.json({isolatedResearchConnection:status?.connected===true,production:{usage:production.usage,level:production.level,allowHistorical:production.allowHistorical},research:{usage:research.usage,level:research.level,allowHistorical:research.allowHistorical},migrationAdmission:production.allowHistorical&&research.allowHistorical},{status:status&&production.usage&&research.usage?200:503,headers:{"Cache-Control":"no-store"}});
}
