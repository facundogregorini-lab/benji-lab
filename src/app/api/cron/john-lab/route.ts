import {timingSafeEqual} from "node:crypto";
import {NextResponse} from "next/server";
import {env} from "@/lib/env";
import {advanceJohnLab} from "@/lib/research/john-intraday-audit";
export const dynamic="force-dynamic";
export const maxDuration=180;
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="production")return NextResponse.json({error:"production only"},{status:403});
 const secret=env().CRON_SECRET;if(!secret||secret.length<16)return NextResponse.json({error:"unauthorized"},{status:401});
 const a=Buffer.from(req.headers.get("authorization")??""),b=Buffer.from("Bearer "+secret);
 if(a.length!==b.length||!timingSafeEqual(a,b))return NextResponse.json({error:"unauthorized"},{status:401});
 try{const r=await advanceJohnLab();return NextResponse.json({status:"ok",result:r});}catch{return NextResponse.json({status:"blocked",reason:"Research admission or execution failed"},{status:503});}
}
