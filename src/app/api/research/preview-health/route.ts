import {NextResponse} from "next/server";
import {researchStatus} from "@/lib/research/status";
// Only Vercel's protected preview deployments; no credentials or business data returned.
export const dynamic="force-dynamic";
export async function GET(){
 if(process.env.VERCEL_ENV!=="preview")return NextResponse.json({error:"not found"},{status:404});
 const status=await researchStatus();
 return NextResponse.json({isolatedResearchConnection:status?.connected===true,schemaReadable:status!==null},{status:status?200:503});
}
