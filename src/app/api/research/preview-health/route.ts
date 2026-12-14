import {NextResponse} from "next/server";
import {researchStatus} from "@/lib/research/status";
import {neonInfrastructure} from "@/lib/infra/neon-usage";
import {PRODUCTION_PROJECT_ID,RESEARCH_PROJECT_ID} from "@/lib/db/research-policy";
// Only SSO-protected Preview; read-only counters, no credentials or business records.
export const dynamic="force-dynamic";
export async function GET(){
 if(process.env.VERCEL_ENV!=="preview")return NextResponse.json({error:"not found"},{status:404});
 const [status,production,research]=await Promise.all([researchStatus(),neonInfrastructure(PRODUCTION_PROJECT_ID,true),neonInfrastructure(RESEARCH_PROJECT_ID,true)]);
 return NextResponse.json({isolatedResearchConnection:status?.connected===true,production:{usage:production.usage,level:production.level,allowHistorical:production.allowHistorical},research:{usage:research.usage,level:research.level,allowHistorical:research.allowHistorical},migrationAdmission:production.allowHistorical&&research.allowHistorical},{status:status&&production.usage&&research.usage?200:503,headers:{"Cache-Control":"no-store"}});
}
