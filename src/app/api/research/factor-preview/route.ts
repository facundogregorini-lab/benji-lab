import {NextResponse} from "next/server";
import {factorIteration,factorState} from "@/lib/research/factor-discovery-lab";
import {factorAudit} from "@/lib/research/factor-discovery-audit";
export const dynamic="force-dynamic";
export const maxDuration=180;
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="preview"||new URL(req.url).searchParams.get("run")!=="reference-v1")return NextResponse.json({error:"not found"},{status:404});
 try{
  const run=await factorIteration("manual",1);
  const state=await factorState(),first=state.runs[0];
  const audit=first?.generation===1&&first.status==="completed"&&first.audit_status==="pending"?await factorAudit("preview"):{status:"not_started"};
  return NextResponse.json({runStatus:run.status,auditStatus:audit.status,latest:(await factorState()).runs[0]},{headers:{"Cache-Control":"private, no-store"}});
 }catch(e){console.error("factor:preview",e instanceof Error?e.name:"unknown");return NextResponse.json({status:"blocked"},{status:503})}
}
