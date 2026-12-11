import {timingSafeEqual} from "node:crypto";
import {NextResponse} from "next/server";
import {env} from "@/lib/env";
import {runBenchy} from "@/lib/audit/benchy";
import {advanceResearch} from "@/lib/experiment/research-cycle";
import {getBenchySettings,isBenchyDue,localScheduleParts} from "@/lib/experiment/benchy-schedule";
import {sql} from "@/lib/db";
import {nyParts,addDays} from "@/lib/calendar/time";
export const maxDuration=800;
export const dynamic="force-dynamic";
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="production")return NextResponse.json({error:"production only"},{status:403});
 const secret=env().CRON_SECRET;if(!secret||secret.length<16)return NextResponse.json({error:"unauthorized"},{status:401});
 const got=Buffer.from(req.headers.get("authorization")??""),want=Buffer.from("Bearer "+secret);
 if(got.length!==want.length||!timingSafeEqual(got,want))return NextResponse.json({error:"unauthorized"},{status:401});
 try{
  const now=new Date(),deadline=now.getTime()+700_000,settings=await getBenchySettings();
  await sql()`update benchy_audits set status='partial',error=case when model is null then 'Ventana operativa agotada; controles objetivos disponibles' else 'Solicitud reservada sin conciliación; sin reintento automático' end,finished_at=now() where status='running' and (model is null and created_at<now()-interval '120 minutes' or model is not null and rubric_version<>'benchy-v2' and created_at<now()-interval '20 minutes')`;
  const [pending]=await sql()<{date:string}[]>`select audit_date::text date from benchy_audits where status='running' and rubric_version='benchy-v2' and model is not null order by created_at limit 1`;
  if(pending&&settings.benchy_enabled){const result=await runBenchy(pending.date,{deadline});return NextResponse.json({ok:true,result});}
  if(!isBenchyDue(settings,now))return NextResponse.json({ok:true,skipped:"Fuera de horario o Benji pausado"});
  const local=localScheduleParts(now),ny=nyParts(now),cutoff=ny.hour>=17?ny.date:addDays(ny.date,-1);
  const [last]=await sql()<{d:string|null}[]>`select max(date)::text d from price_bars where symbol='SPY' and adjustment='all' and not is_mock and date<=${cutoff}`;
  if(!last?.d)return NextResponse.json({ok:true,skipped:"No hay sesión cerrada disponible"});
  // Scheduled production processes have priority; the objective snapshot is still stored.
  const h=now.getUTCHours(),m=now.getUTCMinutes(),weekday=now.getUTCDay();
  const collision=weekday>=1&&weekday<=5&&((m<5&&[11,12,15,17,22].includes(h))||(h===12&&m>=30&&m<35));
  const result=await runBenchy(local.date,{evidenceDate:last.d,deferPaid:collision,deadline});
  const research=Date.now()+90_000<deadline?await advanceResearch(now).catch(()=>({error:"Research progression failed"})):{skipped:"deadline"};
  return NextResponse.json({ok:true,result,research});
 }catch(e){return NextResponse.json({ok:false,error:(e as Error).message},{status:500});}
}
