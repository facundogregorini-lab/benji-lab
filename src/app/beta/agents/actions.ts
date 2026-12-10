"use server";
import {requireBetaGuest,betaThrottle} from "@/lib/auth/beta";
import {sql} from "@/lib/db";
import {revalidatePath} from "next/cache";
import {z} from "zod";
import type {ActionState} from "@/app/(dashboard)/settings/actions";
const schema=z.object({id:z.string().uuid().optional(),name:z.string().trim().min(2).max(60),risk_profile:z.enum(["conservative","moderate","aggressive"]),mandate:z.string().trim().max(6000),position:z.coerce.number().min(1).max(100),sector:z.coerce.number().min(5).max(100),count:z.coerce.number().int().min(1).max(600),positionMode:z.enum(["fixed","model"]),sectorMode:z.enum(["fixed","model"]),countMode:z.enum(["fixed","model"])});
export async function saveGuestAgent(_:ActionState,fd:FormData):Promise<ActionState>{
 const viewer=await requireBetaGuest();
 try{
 if(!await betaThrottle("draft-write",viewer.email,15,3600))throw Error("Límite de cambios alcanzado. Reintentá más tarde.");
 const p=schema.parse({id:fd.get("id")||undefined,name:fd.get("name"),risk_profile:fd.get("risk_profile"),mandate:fd.get("mandate")??"",position:fd.get("position"),sector:fd.get("sector"),count:fd.get("count"),positionMode:fd.get("positionMode"),sectorMode:fd.get("sectorMode"),countMode:fd.get("countMode")});
 const rules={position:p.position,sector:p.sector,count:p.count,positionMode:p.positionMode,sectorMode:p.sectorMode,countMode:p.countMode};
 await sql().begin(async tx=>{
 const auth=await tx`select email from public.app_beta_access where email=${viewer.email} and status='approved' for update`;if(!auth.length)throw Error("Acceso revocado");
 if(p.id){const r=await tx`update public.beta_agent_drafts set name=${p.name},risk_profile=${p.risk_profile},mandate=${p.mandate},risk_rules=${tx.json(rules)},updated_at=now() where id=${p.id} and owner_email=${viewer.email} returning id`;if(!r.length)throw Error("Agente no encontrado");}
 else{const [r]=await tx<{n:number}[]>`select count(*)::int n from public.beta_agent_drafts where owner_email=${viewer.email}`;if(r.n>=5)throw Error("Máximo cinco agentes en borrador");await tx`insert into public.beta_agent_drafts(owner_email,name,risk_profile,mandate,risk_rules) values(${viewer.email},${p.name},${p.risk_profile},${p.mandate},${tx.json(rules)})`;}
 });
 revalidatePath("/beta/agents");return {ok:true,message:"Borrador guardado. No se ejecuta IA."};
 }catch(e){return {ok:false,message:e instanceof z.ZodError?"Revisá los campos.":(e as Error).message};}
}
