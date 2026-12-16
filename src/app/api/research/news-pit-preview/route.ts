import {NextResponse} from "next/server";
import {captureNewsSnapshot,newsResearchState} from "@/lib/research/news-pit";
import {independentState} from "@/lib/research/factor-independent";
export const dynamic="force-dynamic";
export const maxDuration=120;
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="preview"||new URL(req.url).searchParams.get("run")!=="pilot-v1")return NextResponse.json({error:"not found"},{status:404});
 try{return NextResponse.json({capture:await captureNewsSnapshot(),state:await newsResearchState(),independent:await independentState()},{headers:{"Cache-Control":"private, no-store"}})}catch(e){return NextResponse.json({status:"blocked",reason:e instanceof Error?e.message.slice(0,180):"unknown"},{status:503})}
}
