"use server";

import {revalidatePath} from "next/cache";
import {requireBetaOwner} from "@/lib/auth/beta";
import {queueAnalysisRetry} from "@/lib/experiment/analysis";
import {queueTechnicalRetry} from "@/lib/technical/monitor";

export async function retryAgentAction(_: {ok:boolean;message:string},fd:FormData):Promise<{ok:boolean;message:string}>{
 const viewer=await requireBetaOwner();
 try{
  const id=String(fd.get("run_id")??""),kind=String(fd.get("kind")??"");
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||!["fundamental","technical"].includes(kind))throw Error("Ejecución inválida");
  const result=kind==="technical"?await queueTechnicalRetry(id,viewer.email):await queueAnalysisRetry(id,viewer.email);
  if(!("stopReason" in result)||result.stopReason!=="manual_retry_queued")throw Error("No se pudo encolar: el agente está ocupado o no es elegible");
  revalidatePath("/dashboard");revalidatePath("/agents");revalidatePath("/intelligence");
  return {ok:true,message:"Reintento en cola. El motor lo tomará en la siguiente ventana habilitada."};
 }catch(e){return {ok:false,message:(e as Error).message};}
}
