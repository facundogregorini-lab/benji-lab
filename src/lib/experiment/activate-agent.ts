import "server-only";
import { sql } from "@/lib/db";
import { flags } from "@/lib/env";
import { getConfig,getCurrentExperiment } from "@/lib/data/repo";
import { agentProfileSchema,experimentConfigSchema } from "./config";
import { checkModel,verifyDedicatedAccount } from "./agent-accounts";
import { verifyModel } from "@/lib/agent/runner";
import { tradingDays } from "@/lib/calendar/market";
import { addDays,nyDate } from "@/lib/calendar/time";
import { nextTradingDay } from "@/lib/calendar/schedule";

export async function activateAgent(profileId:string,slot:number,actor:string){
 if(process.env.VERCEL==="1"&&process.env.VERCEL_ENV!=="production")throw Error("La activación sólo está disponible en producción");
 const exp=await getCurrentExperiment();
 if(!exp||exp.status!=="active"||!exp.start_date||exp.is_mock||!flags.hasAlpaca()||!flags.hasOpenAI())throw Error("Se requiere un experimento paper activo");
 const {version,config}=await getConfig(exp.id);
 if(config.execution_mode!=="paper")throw Error("Configurá el modo paper antes de activar agentes");
 const profile=config.agent_profiles.find(p=>p.id===profileId&&p.status==="draft");
 if(!profile)throw Error("Estrategia no encontrada o ya activada");
 checkModel(profile.model);
 if(!(await verifyModel(profile.model)).ok)throw Error("Modelo no disponible");
 const internal=profile.methodology==="hybrid"&&profile.execution_backend==="internal_paper";
 const identity=internal?null:await verifyDedicatedAccount(slot,exp.initial_capital,config);
 const today=nyDate();
 const days=await tradingDays(addDays(today,-2),addDays(today,14));
 const start=nextTradingDay(days,today);
 if(!start)throw Error("No hay próxima sesión bursátil");
 const startDate=start<exp.start_date?exp.start_date:start;
 const activated=agentProfileSchema.parse({...profile,status:"active",...(internal?{execution_backend:"internal_paper"}:{account_slot:slot,account_fingerprint:identity!.account_fingerprint})});
 const next=experimentConfigSchema.parse({...config,...(identity?{primary_account_fingerprint:identity.primary_account_fingerprint}:{}),agent_profiles:config.agent_profiles.map(p=>p.id===profileId?activated:p)});
 await sql().begin(async tx=>{
  const [locked]=await tx<{status:string}[]>`select status from experiments where id=${exp.id} for update`;
  const [current]=await tx<{version:number}[]>`select version from settings_versions where experiment_id=${exp.id} order by version desc limit 1 for update`;
  if(locked?.status!=="active"||current?.version!==version)throw Error("La configuración cambió; actualizá la página y reintentá");
  const parts=await tx<{n:number}[]>`select count(*)::int as n from participants where experiment_id=${exp.id} and kind<>'passive_benchmark'`;
  if(parts[0].n>=4)throw Error("Máximo cuatro carteras operativas");
  const used=await tx<{color_slot:number|null}[]>`select color_slot from participants where experiment_id=${exp.id}`;
  const color=internal?[2,3,4].find(n=>!used.some(p=>p.color_slot===n)):slot;
  if(!color)throw Error("No hay slot de visualización disponible");
  await tx`insert into participants(id,experiment_id,slug,kind,display_name,provider,model,initial_capital,color_slot,start_date,active,broker)
    values(${profile.id},${exp.id},${"agent-"+profile.id},'ai_agent',${profile.name},'openai',${profile.model},${exp.initial_capital},${color},${startDate},true,${internal?"internal_paper":"alpaca_paper"})`;
  await tx`insert into ledger_entries(participant_id,entry_type,amount,occurred_at,trade_date,external_ref,note)
    values(${profile.id},'deposit',${exp.initial_capital},(${startDate}::date+time '09:00') at time zone 'America/New_York',${startDate},${"deposit:initial:"+profile.id},'Capital virtual inicial del agente')`;
  await tx`insert into settings_versions(experiment_id,version,config,changed_by,reason)
    values(${exp.id},${version+1},${tx.json(next as never)},${actor},${"Activación de agente: "+profile.name})`;
  await tx`insert into methodology_changes(experiment_id,category,description,before,after,actor)
    values(${exp.id},'settings',${"Agente "+profile.name+" activado desde "+startDate+" en cartera paper independiente"},${tx.json(config as never)},${tx.json(next as never)},${actor})`;
 });
 return startDate;
}
