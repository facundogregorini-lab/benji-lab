import {timingSafeEqual} from "node:crypto";
import {NextResponse} from "next/server";
import {env} from "@/lib/env";
import {runTechnicalCycle} from "@/lib/technical/monitor";
import {technicalCycleFailed} from "@/lib/agent/execution-outcomes";
export const maxDuration=500;
export const dynamic="force-dynamic";
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="production")return NextResponse.json({error:"production only"},{status:403});
 const secret=env().CRON_SECRET;
 if(!secret||secret.length<16)return NextResponse.json({error:"unauthorized"},{status:401});
 const got=Buffer.from(req.headers.get("authorization")??""),want=Buffer.from("Bearer "+secret);
 if(got.length!==want.length||!timingSafeEqual(got,want))return NextResponse.json({error:"unauthorized"},{status:401});
 try{const result=await runTechnicalCycle();const failed=technicalCycleFailed(result);return NextResponse.json({ok:!failed,result},{status:failed?500:200});}catch(e){return NextResponse.json({ok:false,error:(e as Error).message},{status:500});}
}
