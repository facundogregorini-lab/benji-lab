"use server";
import {requireBetaOwner} from "@/lib/auth/beta";
import {sql} from "@/lib/db";
import {revalidatePath} from "next/cache";
import {z} from "zod";
import {runJohnBacktest,monitorJohn} from "@/lib/technical/monitor";
import {getConfig,getCurrentExperiment} from "@/lib/data/repo";
import type {ActionState} from "../settings/actions";
const frequency=z.enum(["daily","hourly","15min"]);
export async function saveJohnFrequency(_:ActionState,fd:FormData):Promise<ActionState>{
 const actor=await requireBetaOwner();
 try{
 const f=frequency.parse(fd.get("frequency")),enabled=fd.get("monitoring")==="on";
 await sql().begin(async tx=>{await tx`update technical_settings set frequency=${f},monitoring_enabled=${enabled},updated_at=now() where singleton=true`;await tx`insert into technical_settings_audit(actor,policy) values(${actor.email},${tx.json({frequency:f,monitoring:enabled})})`;});
 revalidatePath("/agents/technical");return {ok:true,message:"Frecuencia guardada."};
 }catch{return {ok:false,message:"No se pudo guardar la frecuencia."};}
}
export async function saveJohnPolicy(_:ActionState,fd:FormData):Promise<ActionState>{
 const actor=await requireBetaOwner();
 try{
 const monthly=z.coerce.number().min(0).max(30).parse(fd.get("monthly")),run=z.coerce.number().min(.01).max(2.5).parse(fd.get("run")),enabled=fd.get("ai_enabled")==="on";
 const exp=await getCurrentExperiment();if(!exp)throw Error("No hay experimento");
 const {config}=await getConfig(exp.id);
 if(enabled&&(run>monthly||monthly>config.budget.monthly_limit_usd||run>config.budget.max_run_cost_usd))throw Error("Los límites deben respetar el presupuesto global");
 if(enabled){const [test]=await sql()`select 1 from technical_backtests limit 1`;if(!test)throw Error("Primero ejecutá y revisá el backtest diario");}
 await sql().begin(async tx=>{await tx`update technical_settings set ai_enabled=${enabled},monthly_limit_usd=${monthly},max_run_usd=${run},updated_at=now() where singleton=true`;await tx`insert into technical_settings_audit(actor,policy) values(${actor.email},${tx.json({ai_enabled:enabled,monthly,run})})`;});
 revalidatePath("/settings");revalidatePath("/agents/technical");return {ok:true,message:"Política de John guardada."};
 }catch(e){return {ok:false,message:(e as Error).message};}
}
export async function backtestJohn(_:ActionState):Promise<ActionState>{
 await requireBetaOwner();
 try{const r=await runJohnBacktest();revalidatePath("/agents/technical");return {ok:true,message:"Backtest guardado: "+r.start+" a "+r.end};}catch(e){return {ok:false,message:(e as Error).message};}
}
export async function refreshJohn(_:ActionState):Promise<ActionState>{
 await requireBetaOwner();
 try{const r=await monitorJohn();revalidatePath("/agents/technical");return {ok:true,message:JSON.stringify(r).slice(0,240)};}catch(e){return {ok:false,message:(e as Error).message};}
}
