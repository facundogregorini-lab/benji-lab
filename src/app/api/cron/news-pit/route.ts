import {timingSafeEqual} from "node:crypto";
import {NextResponse} from "next/server";
import {env} from "@/lib/env";
import {nyDate,nyMinutes} from "@/lib/calendar/time";
import {captureNewsSnapshot,settleNewsSnapshots} from "@/lib/research/news-pit";
export const dynamic="force-dynamic";
export const maxDuration=120;
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="production")return NextResponse.json({error:"production only"},{status:403});
 const secret=env().CRON_SECRET;if(!secret||secret.length<16)return NextResponse.json({error:"unauthorized"},{status:401});
 const a=Buffer.from(req.headers.get("authorization")??""),b=Buffer.from("Bearer "+secret);
 if(a.length!==b.length||!timingSafeEqual(a,b))return NextResponse.json({error:"unauthorized"},{status:401});
 try{
  const now=new Date(),date=nyDate(now),minutes=nyMinutes(now);
  // Bounded research program: no new cohorts after the agreed review date.
  if(date>"2027-01-21")return NextResponse.json({status:"program_closed"});
  const settled=await settleNewsSnapshots();
  const capture=date<="2027-01-14"&&minutes>=450&&minutes<540?await captureNewsSnapshot():{status:"outside capture window"};
  return NextResponse.json({status:"ok",settled,capture});
 }catch(e){console.error("news:cron",e instanceof Error?e.name:"unknown");return NextResponse.json({status:"blocked",reason:"Quota, data or timestamp admission failed"},{status:503});}
}
