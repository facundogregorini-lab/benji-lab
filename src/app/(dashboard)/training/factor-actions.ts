"use server";
import {requireBetaOwner} from "@/lib/auth/beta";
import {revalidatePath} from "next/cache";
import {factorIteration,factorCadence} from "@/lib/research/factor-discovery-lab";
import {factorAudit} from "@/lib/research/factor-discovery-audit";
export async function factorAction(_state:{message:string;ok:boolean},fd:FormData):Promise<{message:string;ok:boolean}>{
 await requireBetaOwner();
 if(process.env.VERCEL_ENV!=="production")return {message:"Controles disponibles en producción.",ok:false};
 try{
  const a=fd.get("action");
  if(a==="cadence"){await factorCadence(fd.get("automatic")==="on",Number(fd.get("hours")));revalidatePath("/training");return {message:"Frecuencia guardada.",ok:true}}
  if(a==="run"){const n=Number(fd.get("generation"));if(!Number.isInteger(n)||n<1||n>12)throw Error("Invalid generation");const r=await factorIteration("manual",n);revalidatePath("/training");return {message:r.status==="completed"?"Backtest guardado. Revisalo con Astra.":("reason" in r?String(r.reason??"Sin cambios."):"Sin cambios."),ok:r.status==="completed"}}
  if(a==="audit"){const r=await factorAudit("manual");revalidatePath("/training");return {message:r.status==="completed"?"Auditoría guardada.":("reason" in r?String(r.reason??"Sin cambios."):"Sin cambios."),ok:r.status==="completed"}}
  throw Error("Invalid action");
 }catch(e){console.error("factor:action",e instanceof Error?e.name:"unknown");return {message:"No se pudo completar: revisá la conexión o el presupuesto.",ok:false}}
}
