import {timingSafeEqual} from "node:crypto";
import {NextResponse} from "next/server";
import {env} from "@/lib/env";
import {nyParts} from "@/lib/calendar/time";
import {runLongHistory} from "@/lib/experiment/training-history";
import {runFullOhlcHistory,runUniverseHistory} from "@/lib/experiment/training-universe-history";
import {runIdentityHistory} from "@/lib/experiment/training-identity-history";
import {runDecadeReplay} from "@/lib/experiment/training-decade-replay";
export const maxDuration=300;
export const dynamic="force-dynamic";
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="production")return NextResponse.json({error:"production only"},{status:403});
 const secret=env().CRON_SECRET;if(!secret||secret.length<16)return NextResponse.json({error:"unauthorized"},{status:401});
 const a=Buffer.from(req.headers.get("authorization")??""),b=Buffer.from("Bearer "+secret);
 if(a.length!==b.length||!timingSafeEqual(a,b))return NextResponse.json({error:"unauthorized"},{status:401});
 if(process.env.BENJI_BULK_HISTORY_ENABLED!=="true")return NextResponse.json({status:"skipped",reason:"Bulk historical processing paused to protect database transfer quota"});
 const p=nyParts();if(p.hour>=5&&p.hour<21)return NextResponse.json({status:"skipped",reason:"Operational hours"});
 try{
  // Alternate tasks by hour to keep each serverless invocation bounded; no paid model calls.
  const h=new Date().getUTCHours();
  const result=h===3||h===6?await runLongHistory(24):h===4||h===7?await runFullOhlcHistory(64):h===9?await runDecadeReplay():await runUniverseHistory(72,120);
  return NextResponse.json({ok:true,result});
 }catch{return NextResponse.json({ok:false,error:"History acquisition failed; see task journal"},{status:500});}
}
