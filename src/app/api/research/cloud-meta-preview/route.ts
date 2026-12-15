import {NextResponse} from "next/server";
import {cloudMetaDecision} from "@/lib/research/cloud-meta";
export const dynamic="force-dynamic";
export const maxDuration=30;
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="preview"||new URL(req.url).searchParams.get("run")!=="meta-v1")return NextResponse.json({error:"not found"},{status:404});
 try{return NextResponse.json(await cloudMetaDecision(),{headers:{"Cache-Control":"private, no-store"}});}
 catch{return NextResponse.json({status:"blocked",reason:"Required research evidence unavailable"},{status:503,headers:{"Cache-Control":"no-store"}});}
}
