"use server";
import {requireBetaOwner} from "@/lib/auth/beta";
import {sql} from "@/lib/db";
import {revalidatePath} from "next/cache";
import {z} from "zod";
import {randomUUID} from "node:crypto";
import {verifyModel} from "@/lib/agent/runner";
import {runJohnBacktest,runTechnicalCycle} from "@/lib/technical/monitor";
import {getConfig,getCurrentExperiment} from "@/lib/data/repo";
import type {ActionState} from "../settings/actions";
const frequency=z.enum(["daily","hourly","15min"]);
export async function saveJohnFrequency(_:ActionState,fd:FormData):Promise<ActionState>{
 const actor=await requireBetaOwner();
 try{
 const id=String(fd.get("agent_id")??"john"), f=frequency.parse(fd.get("frequency")),enabled=fd.get("monitoring")==="on";
 const name=z.string().trim().min(2).max(60).parse(fd.get("name"));const mandate=z.string().trim().max(6000).parse(fd.get("mandate")??"");const risk=z.enum(["conservative","moderate","aggressive"]).parse(fd.get("risk_profile"));const exposure=z.coerce.number().min(1).max(100).parse(fd.get("max_exposure"))/100;
 await sql().begin(async tx=>{await tx`update technical_agents set name=${name},frequency=${f},monitoring_enabled=${enabled},mandate=${mandate},risk_profile=${risk},max_exposure=${exposure},updated_at=now() where id=${id}`;await tx`insert into technical_settings_audit(actor,policy) values(${actor.email},${tx.json({agent_id:id,name,frequency:f,monitoring:enabled,mandate,risk_profile:risk,max_exposure:exposure})})`;});
 revalidatePath("/agents/technical");return {ok:true,message:"Frecuencia guardada."};
 }catch{return {ok:false,message:"No se pudo guardar la frecuencia."};}
}
export async function saveJohnPolicy(_:ActionState,fd:FormData):Promise<ActionState>{
 const actor=await requireBetaOwner();
 try{
 const id=String(fd.get("agent_id")??"john");
 const monthly=z.coerce.number().min(0).max(30).parse(fd.get("monthly")),run=z.coerce.number().min(.01).max(2.5).parse(fd.get("run")),enabled=fd.get("ai_enabled")==="on";
 const exp=await getCurrentExperiment();if(!exp)throw Error("No hay experimento");
 const {config}=await getConfig(exp.id);
 const model=z.enum(["gpt-6.3-astra","gpt-6.2-astra","gpt-6.2-sol"]).parse(fd.get("model"));const effort=z.enum(["low","medium","high","xhigh","max"]).parse(fd.get("effort"));const verification=await verifyModel(model);if(!verification.ok)throw Error("Modelo no disponible");
 if(enabled&&(run>monthly||monthly>config.budget.monthly_limit_usd||run>config.budget.max_run_cost_usd))throw Error("Los límites deben respetar el presupuesto global");
 await sql().begin(async tx=>{await tx`update technical_agents set model=${model},reasoning_effort=${effort},ai_enabled=${enabled},monthly_limit_usd=${monthly},max_run_usd=${run},updated_at=now() where id=${id}`;await tx`insert into technical_settings_audit(actor,policy) values(${actor.email},${tx.json({agent_id:id,ai_enabled:enabled,monthly,run,model,effort})})`;});
 revalidatePath("/settings");revalidatePath("/agents/technical");return {ok:true,message:"Política de John guardada."};
 }catch(e){return {ok:false,message:(e as Error).message};}
}
export async function backtestJohn(_:ActionState):Promise<ActionState>{
 await requireBetaOwner();
 try{const r=await runJohnBacktest();revalidatePath("/agents/technical");return {ok:true,message:"Backtest guardado: "+r.start+" a "+r.end};}catch(e){return {ok:false,message:(e as Error).message};}
}
export async function refreshJohn(_:ActionState):Promise<ActionState>{
 await requireBetaOwner();
 try{const r=await runTechnicalCycle();revalidatePath("/agents/technical");return {ok:true,message:JSON.stringify(r).slice(0,240)};}catch(e){return {ok:false,message:(e as Error).message};}
}

export async function duplicateTechnicalAgent(_:ActionState,fd:FormData):Promise<ActionState>{
 const actor=await requireBetaOwner();
 try{
 const source=String(fd.get("source_id")??"john");
 const name=z.string().trim().min(2).max(60).parse(fd.get("name"));
 const cadence=frequency.parse(fd.get("frequency"));
 const id="agent-"+randomUUID();
 await sql().begin(async tx=>{
  await tx`select pg_advisory_xact_lock(84261)`;
  const [n]=await tx<{n:number}[]>`select count(*)::int n from public.technical_agents`;
  if(n.n>=8)throw Error("Máximo 8 agentes técnicos");
  const [created]=await tx`insert into public.technical_agents(id,name,frequency,monitoring_enabled,ai_enabled,monthly_limit_usd,max_run_usd,mandate,risk_profile,max_exposure,model,reasoning_effort) select ${id},${name},${cadence},false,false,monthly_limit_usd,max_run_usd,mandate,risk_profile,max_exposure,model,reasoning_effort from public.technical_agents where id=${source} and not exists(select 1 from public.technical_agents where lower(name)=lower(${name})) returning id`;
  if(!created)throw Error("Agente de origen inexistente o nombre duplicado");
  await tx`insert into public.technical_paper_books(strategy,target) values(${id},0)`;
  await tx`insert into technical_settings_audit(actor,policy) values(${actor.email},${tx.json({agent_id:id,source,name,frequency:cadence,event:"duplicate"})})`;
 });
 revalidatePath("/agents");revalidatePath("/agents/technical");revalidatePath("/settings");return {ok:true,message:"Duplicado creado. Activá monitoreo e IA desde su configuración."};
 }catch(e){return {ok:false,message:(e as Error).message};}
}

export async function createTechnicalAgent(_:ActionState,fd:FormData):Promise<ActionState>{
 const actor=await requireBetaOwner();
 try{
 const name=z.string().trim().min(2).max(60).parse(fd.get("name")),cadence=frequency.parse(fd.get("frequency")),mandate=z.string().trim().max(6000).parse(fd.get("mandate")??""),risk=z.enum(["conservative","moderate","aggressive"]).parse(fd.get("risk_profile")),exposure=z.coerce.number().min(1).max(100).parse(fd.get("max_exposure"))/100,id="agent-"+randomUUID();
 await sql().begin(async tx=>{
 await tx`select pg_advisory_xact_lock(84261)`;
 const [n]=await tx<{n:number}[]>`select count(*)::int n from public.technical_agents`;
 if(n.n>=8)throw Error("Máximo 8 agentes técnicos");
 const [created]=await tx`insert into public.technical_agents(id,name,frequency,mandate,risk_profile,max_exposure,monitoring_enabled,ai_enabled) select ${id},${name},${cadence},${mandate},${risk},${exposure},false,false where not exists(select 1 from public.technical_agents where lower(name)=lower(${name})) returning id`;
 if(!created)throw Error("Nombre duplicado");
 await tx`insert into public.technical_paper_books(strategy,target) values(${id},0)`;
 await tx`insert into technical_settings_audit(actor,policy) values(${actor.email},${tx.json({agent_id:id,name,frequency:cadence,mandate,risk_profile:risk,max_exposure:exposure,event:"create"})})`;
 });
 revalidatePath("/agents");revalidatePath("/agents/technical");revalidatePath("/settings");return {ok:true,message:"Agente técnico creado en borrador. Configurá motor y activalo."};
 }catch(e){return {ok:false,message:(e as Error).message};}
}
