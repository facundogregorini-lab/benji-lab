import {NextResponse} from "next/server";
import {persistCloudSpy} from "@/lib/research/cloud-persist";
export const dynamic="force-dynamic";
export const maxDuration=90;
// Explicit one-shot fixed diagnostic, behind Vercel Preview SSO. No production access,
// no order, no model calls, no client-supplied data or symbol. Retry reuses same archive/family.
export async function GET(req:Request){
 const run=new URL(req.url).searchParams.get("run");
 if(process.env.VERCEL_ENV!=="preview"||(run!=="spy-2016-2026-v1"&&run!=="spy-2016-2026-v2"))return NextResponse.json({error:"not found"},{status:404});
 try{return NextResponse.json(await persistCloudSpy(run==="spy-2016-2026-v2"?2:1),{headers:{"Cache-Control":"private, no-store"}});}
 catch(e){const message=e instanceof Error?e.message:"Unknown";const reason=/^(Cloud stage |Research (quota|object storage|storage|connection)|Unexpected research|Stored |Manifest |Archive |Immutable |No family|Preview SIP|Unexpected coverage)/.test(message)?message:"Ingestion or research failed";return NextResponse.json({status:"blocked",reason},{status:503,headers:{"Cache-Control":"no-store"}});}
}
