import {NextResponse} from "next/server";
import {runJohnIteration,johnLabState} from "@/lib/research/john-intraday-lab";
import {runJohnAudit} from "@/lib/research/john-intraday-audit";
export const dynamic="force-dynamic";
export const maxDuration=180;
// Only the protected preview may invoke the first research job. No orders, no production writes
// except the existing shared cost reservation if an explicit audit is admitted.
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="preview"||new URL(req.url).searchParams.get("run")!=="baseline-v1")return NextResponse.json({error:"not found"},{status:404});
 try{
  const run=await runJohnIteration("baseline-preview");
  const state=await johnLabState(),first=state.runs[0];
  const audit=first?.generation===1&&first.status==="completed"&&first.audit_status==="pending"?await runJohnAudit("baseline-preview"):{status:"not_started"};
  const after=await johnLabState(),r=after.runs[0];
  return NextResponse.json({runStatus:run.status,auditStatus:audit.status,generation:r?.generation,result:r?.result,audit:r?.audit,nextProposal:r?.next_proposal,error:r?.error,auditError:r?.audit_error},{headers:{"Cache-Control":"private, no-store"}});
 }catch{return NextResponse.json({status:"blocked",reason:"Research quota, credentials, or dataset admission failed"},{status:503,headers:{"Cache-Control":"no-store"}});}
}
