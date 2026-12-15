import {NextResponse} from "next/server";
import {cloudSectorPanel} from "@/lib/research/cloud-sector";
export const dynamic="force-dynamic";
export const maxDuration=90;
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="preview"||new URL(req.url).searchParams.get("run")!=="sectors-2019-2026-v1")return NextResponse.json({error:"not found"},{status:404});
 try{return NextResponse.json(await cloudSectorPanel(),{headers:{"Cache-Control":"private, no-store"}});}
 catch(e){const m=e instanceof Error?e.message:"Unknown";return NextResponse.json({status:"blocked",reason:/^(Research quota blocked|Research storage (read|write) failed: \d+|Incomplete or invalid panel: [A-Z]+|Invalid panel calendar|Archive integrity failed|Panel manifest mismatch)$/.test(m)?m:"Panel ingestion failed"},{status:503,headers:{"Cache-Control":"no-store"}});}
}
