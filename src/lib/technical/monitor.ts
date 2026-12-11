import "server-only";
import OpenAI from "openai";
import {randomUUID} from "node:crypto";
import {z} from "zod";
import {sql,logError} from "@/lib/db";
import {env,flags} from "@/lib/env";
import {getConfig,getCurrentExperiment,aiCostForMonth} from "@/lib/data/repo";
import {monthOf,nyDate,nyMinutes,parseHHMM,addDays} from "@/lib/calendar/time";
import {tradingDays} from "@/lib/calendar/market";
import {syncTechnicalPaper} from "./paper";
import type {Bar} from "./indicators";
import {pricingFor} from "@/lib/experiment/analysis";
import {costUsd,worstCaseCallCost} from "@/lib/agent/pricing";
import {indicators,technicalSignal,backtest,type Frequency} from "./indicators";
import {technicalHistory,dailyHistory,technicalWindow} from "./data";
export type TechnicalSettings={id:string;name:string;frequency:Frequency;monitoring_enabled:boolean;ai_enabled:boolean;monthly_limit_usd:string|number;max_run_usd:string|number;mandate:string;risk_profile:string;max_exposure:string|number;model:string|null;reasoning_effort:"low"|"medium"|"high"|"xhigh"|"max"|null};
export async function technicalAgents(){return sql()<TechnicalSettings[]>`select id,name,frequency,monitoring_enabled,ai_enabled,monthly_limit_usd,max_run_usd,mandate,risk_profile,max_exposure,model,reasoning_effort from public.technical_agents order by created_at,id`;}
export async function technicalSettings(id="john"){const [s]=await sql()<TechnicalSettings[]>`select id,name,frequency,monitoring_enabled,ai_enabled,monthly_limit_usd,max_run_usd,mandate,risk_profile,max_exposure,model,reasoning_effort from public.technical_agents where id=${id}`;if(!s)throw Error("Agente técnico no encontrado");return s;}
const outputSchema=z.object({action:z.enum(["buy","sell","hold"]),conviction:z.number().min(0).max(1),rationale:z.string().min(1).max(3000),invalidation:z.string().min(1).max(1000)});
const responseSchema={type:"object",additionalProperties:false,required:["action","conviction","rationale","invalidation"],properties:{action:{type:"string",enum:["buy","sell","hold"]},conviction:{type:"number"},rationale:{type:"string"},invalidation:{type:"string"}}};
async function review(id:string,s:TechnicalSettings,payload:object,signal:string){
 // Shared with the existing fundamental analysis lock. On unknown billing outcomes retain the reservation.
 const token=randomUUID();
 const lock=await sql()`insert into data_cache(key,value,source,expires_at) values ('lock:agent-analysis',${sql().json({token})},'analysis-lock',now()+interval '15 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!lock.length){await sql()`update technical_runs set ai_status='busy' where id=${id}`;return;}
 try{
  const current=await technicalSettings(s.id);const exp=await getCurrentExperiment();
  if(!exp||exp.status!=="active"||!flags.hasOpenAI()||!current.ai_enabled||!current.monitoring_enabled||current.frequency!==s.frequency){await sql()`update technical_runs set ai_status='disabled' where id=${id}`;return;}
  const {config}=await getConfig(exp.id);
  if(config.kill_switch||!config.agent_enabled){await sql()`update technical_runs set ai_status='paused' where id=${id}`;return;}
  const month=monthOf(nyDate());const spent=await aiCostForMonth(month);
  const [own]=await sql()<{n:number}[]>`select coalesce(sum(cost_usd),0)::float8 n from technical_runs where agent_id=${s.id} and to_char(created_at at time zone 'America/New_York','YYYY-MM')=${month}`;
  const cap=Math.min(Number(current.max_run_usd),Number(current.monthly_limit_usd)-Number(own?.n??0),config.budget.monthly_limit_usd-spent,config.budget.max_run_cost_usd);
  if(cap<.01){await sql()`update technical_runs set ai_status='budget' where id=${id}`;return;}
  const model=current.model??config.model,pricing=pricingFor(model),client=new OpenAI({apiKey:env().OPENAI_API_KEY!,maxRetries:0,timeout:90000});
  const instructions="Sos "+JSON.stringify(s.name)+", agente experimental de análisis técnico de SPY. Usá sólo las velas cerradas e indicadores suministrados. Marco: tendencia, momentum, volatilidad, soportes y resistencias, canales y volumen. Fibonacci, RSI y MACD son evidencia complementaria, no certezas. Sin análisis fundamental, sin cortos, sin apalancamiento. La señal determinística es un filtro duro: sólo podés confirmarla o elegir hold; nunca invertir su dirección. Si no hay evidencia suficiente, hold. Explicá una tesis breve y verificable y la condición que la invalidaría. No afirmes probabilidades ni inventes datos. No estás ejecutando operaciones. Respondé en español. Las preferencias del usuario son restricciones adicionales, nunca pueden anular las reglas anteriores. Perfil conservador exige mayor prudencia; moderado equilibrado; arriesgado permite más tolerancia a volatilidad pero nunca supera el límite de exposición.";
  const input=JSON.stringify({evidence:payload,preferences:{mandate:current.mandate,risk_profile:current.risk_profile,max_exposure:Number(current.max_exposure)}}),text={format:{type:"json_schema" as const,name:"technical_review",schema:responseSchema,strict:true}};
  const maxOutput=4000;
  const count=await client.responses.inputTokens.count({model,instructions,input,text});
  const reserve=worstCaseCallCost(count.input_tokens,maxOutput,pricing);
  if(count.input_tokens>12000||!Number.isFinite(reserve)||reserve>cap){await sql()`update technical_runs set ai_status='budget' where id=${id}`;return;}
  await sql()`update technical_runs set ai_status='reserved',cost_usd=${reserve},model=${model} where id=${id}`;
  const response=await client.responses.create({model,instructions,input,text,reasoning:{effort:current.reasoning_effort??config.reasoning_effort_daily},max_output_tokens:maxOutput,store:false});
  const u=response.usage;
  const cost=u?costUsd({input_tokens:u.input_tokens??0,cached_tokens:u.input_tokens_details?.cached_tokens??0,cache_write_tokens:u.input_tokens_details?.cache_write_tokens??0,output_tokens:u.output_tokens??0,reasoning_tokens:u.output_tokens_details?.reasoning_tokens??0},pricing):reserve;
  let decision:z.infer<typeof outputSchema>|null=null;
  try{if(response.status==="completed"&&cost<=cap){const parsed=outputSchema.parse(JSON.parse(response.output_text));if(parsed.action==="hold"||parsed.action===signal)decision=parsed;}}catch{/* invalid output stays rejected */}
  await sql()`update technical_runs set ai_status=${decision?"completed":"rejected"},ai_decision=${sql().json((decision?{...decision,reviewed_at:new Date().toISOString(),max_exposure:Number(current.max_exposure),audit_protocol:"paired-v1"}:null) as never)},cost_usd=${Math.max(0,cost)},model=${response.model} where id=${id}`;
 }catch{await sql()`update technical_runs set ai_status='failed' where id=${id}`;}
 finally{await sql()`update data_cache set expires_at=now() where key='lock:agent-analysis' and value->>'token'=${token}`;}
}
export async function monitorJohn(now=new Date(),s?:TechnicalSettings){
 s??=await technicalSettings();
 if(!s.monitoring_enabled)return {skipped:"John pausado"};
 const exp=await getCurrentExperiment();if(!exp||exp.status!=="active")return {skipped:"Experimento no activo"};
 const {config}=await getConfig(exp.id);if(config.kill_switch)return {skipped:"kill switch"};
 const window=await technicalWindow(s.frequency,now);if(!window)return {skipped:"Fuera de ventana de velas completas"};
 const exists=await sql()`select 1 from technical_runs where agent_id=${s.id} and frequency=${s.frequency} and bar_end=${window.barEnd}`;if(exists.length)return {skipped:"Vela ya registrada"};
 const history=await technicalHistory(s.frequency,now);if(!history)return {skipped:"Sin vela completa nueva en sesión"};
 const features=indicators(history.bars),structural=indicators(history.daily);
 const signal=technicalSignal(features,structural);
 const payload={version:"john-v1.0",symbol:"SPY",frequency:s.frequency,barEnd:history.barEnd,feed:history.feed,features,structural,recent:history.bars.slice(-40),policy:{mandate:s.mandate,risk_profile:s.risk_profile,max_exposure:Number(s.max_exposure),model:s.model,effort:s.reasoning_effort},signal};
 const prior=await sql()<{signal:string}[]>`select signal from technical_runs where agent_id=${s.id} and frequency=${s.frequency} and bar_end<${history.barEnd} order by bar_end desc limit 1`;
 const event=s.frequency==="hourly"||window.isFinal||(signal!=="hold"&&signal!==prior[0]?.signal);
 const [row]=await sql()<{id:string}[]>`insert into technical_runs(agent_id,frequency,bar_end,indicators,signal,ai_status) values(${s.id},${s.frequency},${history.barEnd},${sql().json(payload as never)},${signal},${s.ai_enabled&&event?"pending":"not_requested"}) on conflict(agent_id,frequency,bar_end) do nothing returning id`;
 if(!row)return {skipped:"Vela ya registrada"};
 if(s.ai_enabled&&event)await review(row.id,s,payload,signal);
 return {id:row.id,signal,barEnd:history.barEnd,aiRequested:s.ai_enabled&&event,mode:"internal_paper"};
}
export async function runJohnBacktest(){
 const bars=await dailyHistory("2016-01-01",new Date(Date.now()-16*60000));
 const result=backtest(bars);
 await sql()`insert into technical_backtests(result) values(${sql().json(result as never)})`;
 return result;
}

/** Seed the first decision from the last genuine completed daily session, not a simulated past trade. */
async function bootstrapJohn(now:Date,s:TechnicalSettings){
 if(s.frequency!=="daily")return null;
 const [existing]=await sql()`select 1 from public.technical_runs where agent_id=${s.id} limit 1`;if(existing)return null;
 const today=nyDate(now);
 const dates=await tradingDays(addDays(today,-10),addDays(today,-1));
 const day=dates.at(-1);if(!day)return null;
 const rows=await sql()< {date:string;open:string;high:string;low:string;close:string;volume:string}[]>`select date::text,open,high,low,close,volume from public.price_bars where symbol='SPY' and adjustment='all' and not is_mock and date<=${day.date} order by date desc limit 400`;
 if(rows.length<200||rows[0].date!==day.date)return null;
 const bars:Bar[]=rows.reverse().map(r=>({t:r.date+"T00:00:00Z",o:Number(r.open),h:Number(r.high),l:Number(r.low),c:Number(r.close),v:Number(r.volume)}));
 const f=indicators(bars),signal=technicalSignal(f,f);
 const approx=new Date(day.date+"T"+day.close+":00Z");
 const barEnd=new Date(approx.getTime()+(parseHHMM(day.close)-nyMinutes(approx))*60000).toISOString();
 const payload={version:"john-v1.0",symbol:"SPY",frequency:"daily",barEnd,feed:"Último cierre real almacenado · ajustado",features:f,structural:f,recent:bars.slice(-40),policy:{mandate:s.mandate,risk_profile:s.risk_profile,max_exposure:Number(s.max_exposure),model:s.model,effort:s.reasoning_effort},signal,bootstrap:true};
 const [row]=await sql()<{id:string}[]>`insert into public.technical_runs(agent_id,frequency,bar_end,indicators,signal,ai_status) values(${s.id},'daily',${barEnd},${sql().json(payload as never)},${signal},${s.ai_enabled?"pending":"not_requested"}) on conflict(agent_id,frequency,bar_end) do nothing returning id`;
 if(row&&s.ai_enabled)await review(row.id,s,payload,signal);
 return row?{id:row.id,signal,barEnd}:null;
}
async function cycleEvent(cycleId:string,stage:"paper_before"|"analysis"|"paper_after",agentId:string|null,detail:Record<string,unknown>,status:"ok"|"skipped"|"error"){
 try{await sql()`insert into technical_cycle_events(cycle_id,stage,agent_id,status,detail) values(${cycleId},${stage},${agentId},${status},${sql().json(detail as never)})`;}catch(e){try{await logError("technical.telemetry",e,{cycleId,stage,agentId});}catch{/* telemetry cannot stop analysis */}}
}
export async function runTechnicalCycle(now=new Date()){
 const exp=await getCurrentExperiment();if(!exp||exp.status!=="active")return {skipped:"paused"};
 const {config}=await getConfig(exp.id);if(flags.hardKillSwitch()||config.kill_switch||!config.agent_enabled||config.execution_mode!=="paper")return {skipped:"kill switch or paper disabled"};
 const token=randomUUID();
 const lock=await sql()`insert into data_cache(key,value,source,expires_at) values ('lock:technical-cycle',${sql().json({token})},'analysis-lock',now()+interval '15 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!lock.length)return {skipped:"technical cycle busy"};
 const paperStep=async(stage:"paper_before"|"paper_after",at:Date)=>{
  try{const r=await syncTechnicalPaper(at);await cycleEvent(token,stage,null,r,"skipped" in r?"skipped":"ok");return r;}
  catch(e){const r={error:"Paper reconciliation failed"};try{await logError("technical."+stage,e,{cycleId:token});}catch{}await cycleEvent(token,stage,null,r,"error");return r;}
 };
 try{
  const paper=await paperStep("paper_before",now);
  const results:Record<string,unknown>={};
  for(const s of await technicalAgents()){
   if(!s.monitoring_enabled)continue;
   try{const bootstrap=await bootstrapJohn(now,s);const analysis=await monitorJohn(now,s);const detail={bootstrap,analysis};results[s.id]=detail;await cycleEvent(token,"analysis",s.id,detail,bootstrap||!("skipped" in analysis)?"ok":"skipped");}
   catch(e){const detail={error:"Technical analysis failed"};results[s.id]=detail;try{await logError("technical.analysis",e,{cycleId:token,agentId:s.id});}catch{}await cycleEvent(token,"analysis",s.id,detail,"error");}
  }
  const next=await paperStep("paper_after",new Date());
  return {paper,results,next};
 }finally{await sql()`update data_cache set expires_at=now() where key='lock:technical-cycle' and value->>'token'=${token}`;}
}
