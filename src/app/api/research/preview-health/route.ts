import {NextResponse} from "next/server";
import OpenAI from "openai";
import {env} from "@/lib/env";
import {sql} from "@/lib/db";
import {researchStatus} from "@/lib/research/status";
import {neonInfrastructure} from "@/lib/infra/neon-usage";
import {PRODUCTION_PROJECT_ID,RESEARCH_PROJECT_ID} from "@/lib/db/research-policy";
// Only SSO-protected Preview; read-only counters, no credentials or business records.
export const dynamic="force-dynamic";
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="preview")return NextResponse.json({error:"not found"},{status:404});
 if(new URL(req.url).searchParams.get("probe")==="cliff-two-failures"){
  try{
   const rows=await sql()<{response_ids:string[]}[]>`select response_ids from agent_runs where id in ('057a80da-67eb-421e-866a-a578f6d89534','fa807b6b-a32c-4c12-8c1a-d271fee744d8') and status='failed' order by started_at`;
   if(rows.length!==2||rows.some(r=>r.response_ids.length!==1))throw Error("Unexpected diagnostic shape");
   const client=new OpenAI({apiKey:env().OPENAI_API_KEY,maxRetries:0,timeout:12000});
   const safe=(v:unknown)=>typeof v==="string"&&/^[a-zA-Z0-9_.-]{1,100}$/.test(v)?v:null;
   const result=await Promise.all(rows.map(async(row)=>{try{
    const r=await client.responses.retrieve(row.response_ids[0]);
    return {status:safe(r.status),model:safe(r.model),errorCode:safe(r.error?.code),incompleteReason:safe(r.incomplete_details?.reason),usagePresent:!!r.usage,input:r.usage?.input_tokens??null,output:r.usage?.output_tokens??null};
   }catch(e){const a=e as {status?:number;code?:string};return {retrievalFailed:true,httpStatus:a.status??null,errorCode:safe(a.code)};}}));
   return NextResponse.json({result},{headers:{"Cache-Control":"no-store"}});
  }catch{return NextResponse.json({error:"diagnostic unavailable"},{status:503});}
 }
 const [status,production,research]=await Promise.all([researchStatus(),neonInfrastructure(PRODUCTION_PROJECT_ID,true),neonInfrastructure(RESEARCH_PROJECT_ID,true)]);
 return NextResponse.json({isolatedResearchConnection:status?.connected===true,production:{usage:production.usage,level:production.level,allowHistorical:production.allowHistorical},research:{usage:research.usage,level:research.level,allowHistorical:research.allowHistorical},migrationAdmission:production.allowHistorical&&research.allowHistorical},{status:status&&production.usage&&research.usage?200:503,headers:{"Cache-Control":"no-store"}});
}
