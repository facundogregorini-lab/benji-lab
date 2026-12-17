import {timingSafeEqual} from "node:crypto";
import {NextResponse} from "next/server";
import {env,flags} from "@/lib/env";
import {sql} from "@/lib/db";
import {runAnalysis} from "@/lib/experiment/analysis";
import {summarizeAgentOutcomes} from "@/lib/agent/execution-outcomes";
import {getCurrentExperiment,getConfig,getParticipants} from "@/lib/data/repo";
import {eligibleAgents,isInternalAgent} from "@/lib/experiment/agent-routing";
import {nyDate,nyMinutes,parseHHMM} from "@/lib/calendar/time";
import {calendarAround,tradingDayInfo} from "@/lib/calendar/market";
import {previousTradingDay} from "@/lib/calendar/schedule";
export const maxDuration=800;
export const dynamic="force-dynamic";
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="production")return NextResponse.json({error:"production only"},{status:403});
 const secret=env().CRON_SECRET;if(!secret||secret.length<16)return NextResponse.json({error:"unauthorized"},{status:401});
 const a=Buffer.from(req.headers.get("authorization")??""),b=Buffer.from("Bearer "+secret);if(a.length!==b.length||!timingSafeEqual(a,b))return NextResponse.json({error:"unauthorized"},{status:401});
 try{
  const today=nyDate(),exp=await getCurrentExperiment(),session=await tradingDayInfo(today);
  if(!exp||exp.status!=="active"||!session||nyMinutes()>parseHHMM(session.close)-60||flags.hardKillSwitch())return NextResponse.json({skipped:"not eligible"});
  const {config}=await getConfig(exp.id);if(config.kill_switch||!config.agent_enabled||config.execution_mode!=="paper")return NextResponse.json({skipped:"paper paused"});
  const agents=eligibleAgents(await getParticipants(exp.id),config,today).filter(p=>isInternalAgent(p,config));
  if(!agents.length)return NextResponse.json({skipped:"no internal agents"});
  const [prep]=await sql()<{status:string}[]>`select status from job_runs where job='prepare' and run_key=${today}`;if(prep?.status!=="succeeded")return NextResponse.json({skipped:"prepare pending"});
  const cutoff=previousTradingDay(await calendarAround(today),today);if(!cutoff)return NextResponse.json({skipped:"no previous session"});
  const result=await runAnalysis({runType:"daily",tradingDate:today,cutoffDate:cutoff,isScheduledRebalance:false,internalOnly:true,deadline:Date.now()+700000});
  const {pending,failed,terminal}=summarizeAgentOutcomes(result);
  if(failed)console.error("[hybrid.analysis] new failure",{agents:Object.entries(result).filter(([,v])=>summarizeAgentOutcomes({v}).failed).map(([slug])=>slug)});
  return NextResponse.json({ok:!failed&&!pending&&!terminal,pending,terminal,result},{status:failed?500:pending?202:200});
 }catch(e){return NextResponse.json({ok:false,error:(e as Error).message},{status:500});}
}
