import {timingSafeEqual} from "node:crypto";
import {NextResponse} from "next/server";
import {env} from "@/lib/env";
import {migrateResearchBatch} from "@/lib/research/migration";
import {advanceResearch} from "@/lib/experiment/research-cycle";
export const dynamic="force-dynamic";
export const maxDuration=180;
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="production")return NextResponse.json({error:"production only"},{status:403});
 const secret=env().CRON_SECRET;if(!secret||secret.length<16)return NextResponse.json({error:"unauthorized"},{status:401});
 const a=Buffer.from(req.headers.get("authorization")??""),b=Buffer.from("Bearer "+secret);
 if(a.length!==b.length||!timingSafeEqual(a,b))return NextResponse.json({error:"unauthorized"},{status:401});
 try{const start=Date.now(),result=await advanceResearch();const migration=Date.now()-start<40_000?await migrateResearchBatch(start+130_000):{status:"blocked",reason:"Operational evidence has priority"};return NextResponse.json({ok:true,result,migration});}catch{return NextResponse.json({ok:false,error:"Research cycle failed"},{status:500});}
}
