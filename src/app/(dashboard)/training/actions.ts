"use server";
import {requireBetaOwner} from "@/lib/auth/beta";
import {sql,logError} from "@/lib/db";
import {runTraining} from "@/lib/experiment/training";
import {revalidatePath} from "next/cache";
export async function setTrainingEnabled(fd:FormData){
 await requireBetaOwner();
 const v=fd.get("enabled");if(v!=="true"&&v!=="false")throw Error("Invalid state");
 await sql()`update training_settings set enabled=${v==="true"},updated_at=now() where id`;
 revalidatePath("/training");
}
export async function reviewLearning(fd:FormData){
 await requireBetaOwner();
 const id=String(fd.get("id")??""),status=fd.get("status");
 if(!/^[a-f0-9-]{36}$/i.test(id)||(status!=="reviewed"&&status!=="rejected"))throw Error("Invalid review");
 await sql()`update training_learnings set status=${status} where id=${id}::uuid and status='candidate'`;
 revalidatePath("/training");
}
export async function runTrainingNow(_previous:{message:string;ok:boolean}, _formData:FormData):Promise<{message:string;ok:boolean}>{
 await requireBetaOwner();
 if(process.env.VERCEL_ENV!=="production")return {message:"Disponible únicamente en producción.",ok:false};
 try{
  const result=await runTraining(new Date(),{trigger:"manual"});
  revalidatePath("/training");
  if(result.status==="skipped"){
   const reasons:Record<string,string>={"paused":"El Training Lab está pausado.","operational job active":"Hay un proceso operativo activo; intentá de nuevo cuando termine.","training running":"Ya hay un entrenamiento en curso.","no data":"No hay precios de sesiones cerradas disponibles.","production priority":"Prioridad de producción."};
   return {message:reasons[result.reason??""]??"No se inició el entrenamiento.",ok:false};
  }
  const labels:Record<string,string>={completed:"completado",unchanged:"ya evaluado",failed:"falló"};
  const summary=Object.entries(result.results??{}).map(([key,value])=>(key==="ed"?"Ed":key==="john"?"John Diario":key==="hourly"?"John Intradiario":key)+": "+(labels[value]??value)).join(" · ");
  const failed=Object.values(result.results??{}).includes("failed");
  return {message:(result.status==="partial"?"Ejecución parcial: ":"")+(summary||"Sin nuevos resultados.")+(failed?". Revisá los detalles del historial.":""),ok:result.status==="finished"&&!failed};
 }catch(e){
  await logError("training-manual",e,{trigger:"manual"}).catch(()=>{});
  revalidatePath("/training");
  return {message:"No se pudo completar el entrenamiento. Revisá el historial e intentá nuevamente.",ok:false};
 }
}

export async function setBenchySettings(fd:FormData){
 await requireBetaOwner();
 const frequency=String(fd.get("frequency")),time=String(fd.get("time")),budget=Number(fd.get("budget")),monthly=Number(fd.get("monthly")),weekday=Number(fd.get("weekday")),monthday=Number(fd.get("monthday"));
 if(!["daily","weekdays","weekly","monthly"].includes(frequency)||!/^([01]\d|2[0-3]):(00|15|30|45)$/.test(time)||!Number.isFinite(budget)||budget<0||budget>10||Math.abs(budget*100-Math.round(budget*100))>1e-6||!Number.isFinite(monthly)||monthly<0||monthly>100||Math.abs(monthly*100-Math.round(monthly*100))>1e-6||!Number.isInteger(weekday)||weekday<0||weekday>6||!Number.isInteger(monthday)||monthday<1||monthday>28)throw Error("Configuración inválida");
 const [hour,minute]=time.split(":").map(Number);
 await sql()`update training_settings set benchy_enabled=${fd.get("enabled")==="on"},benchy_frequency=${frequency},benchy_hour=${hour},benchy_minute=${minute},benchy_weekday=${weekday},benchy_monthday=${monthday},benchy_set_budget_usd=${budget},benchy_monthly_budget_usd=${monthly},updated_at=now() where id`;
 revalidatePath("/training");revalidatePath("/benchy");
}

export async function reviewResearchCandidate(fd:FormData){
 await requireBetaOwner();
 const id=String(fd.get("id")??""),status=fd.get("status");
 if(!/^[a-f0-9-]{36}$/i.test(id)||(status!=="reviewed"&&status!=="rejected"))throw Error("Invalid review");
 await sql()`update research_hypotheses set status=${status},updated_at=now(),reason='Revisión humana registrada; no modifica producción' where id=${id}::uuid and status='review_ready'`;
 revalidatePath("/training");
}
