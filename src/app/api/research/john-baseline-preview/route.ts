import {NextResponse} from "next/server";
import {runJohnIteration,johnLabState} from "@/lib/research/john-intraday-lab";
import {runJohnAudit} from "@/lib/research/john-intraday-audit";
export const dynamic="force-dynamic";
export const maxDuration=180;
// One-shot operator smoke test on Vercel-protected preview; not part of production release.
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="preview"||new URL(req.url).searchParams.get("run")!=="john-generation-2")return NextResponse.json({error:"not found"},{status:404});
 try{
  const run=await runJohnIteration("manual",2);
  const state=await johnLabState(),r=state.runs[0];
  const audit=r?.generation===2&&r.status==="completed"&&r.audit_status==="pending"?await runJohnAudit("baseline-preview"):{status:"not_started"};
  const after=await johnLabState();
  return NextResponse.json({runStatus:run.status,auditStatus:audit.status,latest:after.runs[0]},{headers:{"Cache-Control":"private, no-store"}});
 }catch{return NextResponse.json({status:"blocked",reason:"Research admission failed"},{status:503});}
}
