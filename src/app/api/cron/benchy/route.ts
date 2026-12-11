import {timingSafeEqual} from "node:crypto";
import {NextResponse} from "next/server";
import {env} from "@/lib/env";
import {runBenchy} from "@/lib/audit/benchy";
import {advanceResearch} from "@/lib/experiment/research-cycle";
import {getBenchySettings,isBenchyDue,localScheduleParts} from "@/lib/experiment/benchy-schedule";
import {sql} from "@/lib/db";
import {nyParts,addDays} from "@/lib/calendar/time";
export const maxDuration=180;
export const dynamic="force-dynamic";
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="production")return NextResponse.json({error:"production only"},{status:403});
 const secret=env().CRON_SECRET;if(!secret||secret.length<16)return NextResponse.json({error:"unauthorized"},{status:401});
 const got=Buffer.from(req.headers.get("authorization")??""),want=Buffer.from("Bearer "+secret);
 if(got.length!==want.length||!timingSafeEqual(got,want))return NextResponse.json({error:"unauthorized"},{status:401});
 try{
  const now=new Date(),settings=await getBenchySettings();
  await sql()`update benchy_audits set status='partial',error=case when model is null then 'Ventana operativa agotada; controles objetivos disponibles' else 'Solicitud reservada sin conciliación; sin reintento automático' end,finished_at=now() where status='running' and (model is null and created_at<now()-interval '120 minutes' or model is not null and created_at<now()-interval '20 minutes')`;
  if(!isBenchyDue(settings,now))return NextResponse.json({ok:true,skipped:"Fuera de horario o Benji pausado"});
  const local=localScheduleParts(now),ny=nyParts(now),cutoff=ny.hour>=17?ny.date:addDays(ny.date,-1);
  const [last]=await sql()<{d:string|null}[]>`select max(date)::text d from price_bars where symbol='SPY' and adjustment='all' and not is_mock and date<=${cutoff}`;
  if(!last?.d)return NextResponse.json({ok:true,skipped:"No hay sesión cerrada disponible"});
  // Scheduled production processes have priority; the objective snapshot is still stored.
  const h=now.getUTCHours(),m=now.getUTCMinutes(),weekday=now.getUTCDay();
  const collision=weekday>=1&&weekday<=5&&((m<5&&[11,12,15,17,22].includes(h))||(h===12&&m>=30&&m<35));
  const result=await runBenchy(local.date,{evidenceDate:last.d,deferPaid:collision});
  const research=await advanceResearch(now).catch(()=>({error:"Research progression failed"}));
  return NextResponse.json({ok:true,result,research});
 }catch(e){return NextResponse.json({ok:false,error:(e as Error).message},{status:500});}
}
