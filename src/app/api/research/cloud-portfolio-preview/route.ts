import {NextResponse} from "next/server";
import {loadCloudSectorPanel} from "@/lib/research/cloud-sector";
import {evaluatePersistent} from "@/lib/research/persistent-portfolio";
import {decideResearchNext} from "@/lib/research/meta-policy";
import {researchSql} from "@/lib/db/research";
import {digest} from "@/lib/research/research-protocol";
export const dynamic="force-dynamic";
export const maxDuration=90;
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="preview"||new URL(req.url).searchParams.get("run")!=="persistent-sector-v1")return NextResponse.json({error:"not found"},{status:404});
 try{
  const {panel}=await loadCloudSectorPanel(),db=await researchSql();
  const id=digest({panel:panel.id,protocol:"benji-persistent-sector-v1"});
  const [prior]=await db<{result:ReturnType<typeof evaluatePersistent>&{next:unknown}}[]>`select result from research.lab_quant_diagnostics where id=${id}`;
  if(prior)return NextResponse.json({status:"completed",reused:true,...prior.result},{headers:{"Cache-Control":"private, no-store"}});
  const result=evaluatePersistent(panel),next=decideResearchNext({trials:result.trials.length,eligible:result.eligible,bestStressExcess:Math.max(...result.trials.map(t=>t.stressExcessPct)),pending:0,budgetVerified:false,fundamentalsVerified:false,modelEnabled:false});
  const stored={...result,next};
  await db`insert into research.lab_quant_diagnostics(id,panel_id,protocol,result) values(${id},${panel.id},${result.protocol},${db.json(stored as never)}) on conflict do nothing`;
  return NextResponse.json({status:"completed",reused:false,...stored},{headers:{"Cache-Control":"private, no-store"}});
 }catch{return NextResponse.json({status:"blocked",reason:"Portfolio research failed"},{status:503,headers:{"Cache-Control":"no-store"}});}
}
