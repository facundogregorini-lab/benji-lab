"use server";
import {requireBetaOwner} from "@/lib/auth/beta";
import {revalidatePath} from "next/cache";
import {runJohnIteration,setJohnCadence} from "@/lib/research/john-intraday-lab";
import {runJohnAudit} from "@/lib/research/john-intraday-audit";
export async function johnAction(_state:{message:string;ok:boolean},fd:FormData){
 await requireBetaOwner();
 if(process.env.VERCEL_ENV!=="production")return {message:"Los controles se habilitan en producción después de validar el entorno.",ok:false};
 try{
  const action=fd.get("action");let result;
  if(action==="cadence"){await setJohnCadence(fd.get("automatic")==="on",Number(fd.get("hours")));revalidatePath("/training");return {message:"Frecuencia guardada.",ok:true};}
  if(action==="run"){const expected=Number(fd.get("expectedGeneration"));if(!Number.isInteger(expected)||expected<1||expected>36)throw Error("Invalid generation");result=await runJohnIteration("manual",expected);if(result.status==="completed") {const audit=await runJohnAudit("manual");revalidatePath("/training");return {message:audit.status==="completed"?"Backtest y auditoría completados.":"Backtest completado; revisión pendiente o bloqueada.",ok:true};}}
  else if(action==="audit")result=await runJohnAudit("manual");
  else throw Error("Invalid action");
  revalidatePath("/training");return {message:result.status==="completed"?"Revisión completada.":("reason" in result?String(result.reason):"Sin cambios."),ok:result.status==="completed"};
 }catch(e){console.error("john:action",e instanceof Error?e.name:"unknown");return {message:"No se pudo completar. Revisá el estado y los límites del laboratorio.",ok:false};}
}
