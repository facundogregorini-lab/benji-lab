"use server";
import {requireBetaOwner} from "@/lib/auth/beta";
import {revalidatePath} from "next/cache";
import {executeIndependent} from "@/lib/research/factor-independent";
export async function independentAction(_state:{message:string;ok:boolean},fd:FormData):Promise<{message:string;ok:boolean}>{
 await requireBetaOwner();if(fd.get("confirm")!=="yes")return {message:"Confirmá el uso único de la muestra.",ok:false};
 const generation=Number(fd.get("generation"));if(!Number.isInteger(generation)||generation<1||generation>12)return {message:"Generación inválida.",ok:false};
 try{const r=await executeIndependent(generation);revalidatePath("/training");return {message:r.status==="completed"?"Evaluación independiente registrada. No se puede repetir.":"reason" in r?String(r.reason):"Sin cambios.",ok:r.status==="completed"};}catch{return {message:"Evaluación bloqueada por infraestructura o integridad.",ok:false}}
}
