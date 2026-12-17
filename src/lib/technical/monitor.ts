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
import {directionalEnabled,exposureCap,DIRECTIONAL_VERSION} from "./long-short";
import type {Bar} from "./indicators";
import {pricingFor} from "@/lib/experiment/analysis";
import {retrieveSettledResponse} from "@/lib/agent/runner";
import {costUsd,worstCaseCallCost} from "@/lib/agent/pricing";
import {withAgentExecution,withBudgetAdmission} from "@/lib/agent/budget-reservation";
import {durableResponse,WorkflowPending,fingerprint} from "@/lib/agent/background";
import {workflowJournal} from "@/lib/agent/workflow-journal";
import {providerRequest,failureCode} from "@/lib/agent/reliability";
import {hasReportedUsage,responseDiagnostic} from "@/lib/agent/response-diagnostic";
import {technicalReviewFailed,technicalRetrySafe,type ReviewAccounting} from "@/lib/agent/execution-outcomes";
import {indicators,technicalSignal,backtest,type Frequency} from "./indicators";
import {technicalHistory,dailyHistory,technicalWindow} from "./data";
export type TechnicalSettings={id:string;name:string;frequency:Frequency;monitoring_enabled:boolean;ai_enabled:boolean;monthly_limit_usd:string|number;max_run_usd:string|number;mandate:string;risk_profile:string;max_exposure:string|number;model:string|null;reasoning_effort:"low"|"medium"|"high"|"xhigh"|"max"|null};
export async function technicalAgents(){return sql()<TechnicalSettings[]>`select id,name,frequency,monitoring_enabled,ai_enabled,monthly_limit_usd,max_run_usd,mandate,risk_profile,max_exposure,model,reasoning_effort from public.technical_agents order by created_at,id`;}
export async function technicalSettings(id="john"){const [s]=await sql()<TechnicalSettings[]>`select id,name,frequency,monitoring_enabled,ai_enabled,monthly_limit_usd,max_run_usd,mandate,risk_profile,max_exposure,model,reasoning_effort from public.technical_agents where id=${id}`;if(!s)throw Error("Agente técnico no encontrado");return s;}
const outputSchema=z.object({action:z.enum(["buy","sell","hold","flat"]),conviction:z.number().min(0).max(1),rationale:z.string().min(1).max(3000),invalidation:z.string().min(1).max(1000)});
const responseSchema={type:"object",additionalProperties:false,required:["action","conviction","rationale","invalidation"],properties:{action:{type:"string",enum:["buy","sell","hold"]},conviction:{type:"number"},rationale:{type:"string"},invalidation:{type:"string"}}};
async function review(id:string,s:TechnicalSettings,payload:object,signal:string,deadline=Date.now()+420_000){
 return withAgentExecution("technical:"+s.id,async()=>{
  const [row]=await sql()<{ai_status:string;bar_end:string;cost_usd:number;model:string|null;retry_attempt:number;prior_cost:number}[]>`select ai_status,bar_end::text,cost_usd::float8,model,coalesce((indicators->'manual_retry'->>'attempt')::int,0) retry_attempt,coalesce((indicators->'manual_retry'->>'prior_cost')::float8,0) prior_cost from technical_runs where id=${id}`;
  if(!row||!["pending","busy","reserved"].includes(row.ai_status))return {skipped:"review already settled"};
  const journal=workflowJournal("technical-"+id+(row.retry_attempt?":retry:"+row.retry_attempt:""));
  // Retry bookkeeping is not evidence for the model.
  const evidence={...payload} as Record<string,unknown>;delete evidence.manual_retry;delete evidence.retry_history;delete evidence.review_accounting;
  const directional=directionalEnabled(s.id)&&evidence.version===DIRECTIONAL_VERSION;
  const priorCost=row.prior_cost;
  const stored=await journal.get("request");
  type Saved={model:string;instructions:string;input:string;effort:"low"|"medium"|"high"|"xhigh"|"max";maxOutput:number;reserve:number;cap:number;exposure:number;policyHash:string};
  let saved=stored?JSON.parse(stored) as Saved:null;
  let reserved=row.ai_status==="reserved";
  let accepted=false;
  const setStatus=async(status:string,accounting:ReviewAccounting={state:reserved?"unverified":"not_submitted"})=>{
   await sql()`update technical_runs set ai_status=${status},indicators=indicators||jsonb_build_object('review_accounting',${sql().json(accounting as never)}) where id=${id}`;
   return {status,...(accounting.diagnostic?{diagnostic:accounting.diagnostic}:{})};
  };
  if(row.ai_status==="reserved"&&!saved)return {status:"reserved",reason:"legacy reservation requires reconciliation"};
  const current=await technicalSettings(s.id),exp=await getCurrentExperiment();
  const policyHash=fingerprint({frequency:current.frequency,mandate:current.mandate,risk:current.risk_profile,exposure:Number(current.max_exposure),model:current.model,effort:current.reasoning_effort});
  const latestWindow=async()=>{
   const now=new Date(),window=await technicalWindow(s.frequency,now);
   if(window&&Date.parse(window.barEnd)===Date.parse(row.bar_end))return true;
   // The initial previous-close bootstrap is allowed only before a newer daily close.
   return !!(payload as {bootstrap?:boolean}).bootstrap&&s.frequency==="daily"&&Date.now()-Date.parse(row.bar_end)<36*3600000&&!window;
  };
  const currentConfig=exp?await getConfig(exp.id):null;
  const allowed=()=>!!exp&&exp.status==="active"&&flags.hasOpenAI()&&current.ai_enabled&&current.monitoring_enabled&&current.frequency===s.frequency&&!!currentConfig&&!flags.hardKillSwitch()&&!currentConfig.config.kill_switch&&currentConfig.config.agent_enabled;
  if(row.ai_status!=="reserved"&&(!allowed()||!await latestWindow()))return setStatus(allowed()?"expired":"disabled");
  if(!currentConfig)return {status:"reserved",reason:"experiment unavailable"};
  const config=currentConfig.config,month=monthOf(nyDate());
  const client=new OpenAI({apiKey:env().OPENAI_API_KEY!,maxRetries:0,timeout:90000});
  const text={format:{type:"json_schema" as const,name:"technical_review",schema:directional?{...responseSchema,properties:{...responseSchema.properties,action:{type:"string",enum:["buy","sell","hold","flat"]}}}:responseSchema,strict:true}};
  const available=async()=>{
   const fresh=await technicalSettings(s.id),latest=await getConfig(exp!.id);
   if(!fresh.ai_enabled||!fresh.monitoring_enabled||flags.hardKillSwitch()||latest.config.kill_switch||!latest.config.agent_enabled||fresh.frequency!==s.frequency)throw Error("Technical policy paused");
   const spent=await aiCostForMonth(month);
   const [own]=await sql()<{n:number}[]>`select coalesce(sum(cost_usd),0)::float8 n from technical_runs where agent_id=${s.id} and to_char(created_at at time zone 'America/New_York','YYYY-MM')=${month}`;
   return Math.min(Number(fresh.max_run_usd),Number(fresh.monthly_limit_usd)-Number(own?.n??0),latest.config.budget.monthly_limit_usd-spent,latest.config.budget.max_run_cost_usd);
  };
  try{
   if(!saved){
    const model=current.model??config.model,pricing=pricingFor(model),maxOutput=4000;
    const instructions="Sos "+JSON.stringify(s.name)+", agente experimental de análisis técnico de SPY. Usá sólo las velas cerradas e indicadores suministrados. Marco: tendencia, momentum, volatilidad, soportes y resistencias, canales y volumen. Fibonacci, RSI y MACD son evidencia complementaria, no certezas. Sin análisis fundamental ni apalancamiento. "+(directional?"Paper interno bidireccional: buy propone exposición larga; sell propone exposición corta (cerrar largo si existe y abrir corto); hold conserva posición, no abre una nueva; flat cierra cualquier posición y queda en efectivo. La exposición objetivo máxima está limitada por la frecuencia. Si es intradiario, cierre obligatorio al final de sesión. No confirmes sell sólo porque no conviene comprar: exigí una tesis bajista verificable; si no, hold.":"Sin cortos.")+" La señal determinística es un filtro duro: sólo podés confirmarla o elegir hold"+(directional?" o flat":"")+"; nunca invertir su dirección. Si no hay evidencia suficiente, hold. Explicá una tesis breve y verificable y la condición que la invalidaría. No afirmes probabilidades ni inventes datos. No estás ejecutando operaciones. Respondé en español. Las preferencias del usuario son restricciones adicionales, nunca pueden anular las reglas anteriores. Perfil conservador exige mayor prudencia; moderado equilibrado; arriesgado permite más tolerancia a volatilidad pero nunca supera el límite de exposición.";
    const input=JSON.stringify({evidence,preferences:{mandate:current.mandate,risk_profile:current.risk_profile,max_exposure:directional?exposureCap(s.id,s.frequency,Number(current.max_exposure)):Number(current.max_exposure)}});
    const count=await providerRequest("count",deadline,timeout=>client.responses.inputTokens.count({model,instructions,input,text},{timeout}));
    const reserve=worstCaseCallCost(count.input_tokens,maxOutput,pricing),cap=await available();
    if(count.input_tokens>12000||!Number.isFinite(reserve)||reserve>cap||cap<.01)return setStatus("budget");
    saved={model,instructions,input,effort:current.reasoning_effort??config.reasoning_effort_daily,maxOutput,reserve,cap,exposure:directional?exposureCap(s.id,s.frequency,Number(current.max_exposure)):Number(current.max_exposure),policyHash};
    await journal.put("request",JSON.stringify(saved));
   }
   const request=saved;
   const pricing=pricingFor(request.model);
   const params={model:request.model,instructions:request.instructions,input:request.input,text,reasoning:{effort:request.effort},max_output_tokens:request.maxOutput,store:true,background:true};
   const response=await durableResponse(journal,"review",params,deadline,{
    create:timeout=>client.responses.create(params,{timeout}),retrieve:(responseId,timeout)=>client.responses.retrieve(responseId,{},{timeout}),
    beforeSubmit:()=>withBudgetAdmission(async()=>{
     const [claim]=await sql()<{ai_status:string}[]>`select ai_status from technical_runs where id=${id}`;
     if(!claim||!["pending","busy"].includes(claim.ai_status))throw Error("Prior technical submission requires reconciliation");
     if(policyHash!==request.policyHash||!await latestWindow())throw Error("Technical decision expired or policy changed");
     if(request.reserve>await available())throw new WorkflowPending("technical_budget_wait");
     await sql()`update technical_runs set ai_status='reserved',cost_usd=${priorCost+request.reserve},model=${request.model},indicators=indicators||jsonb_build_object('review_accounting',${sql().json({state:"reserved"} as never)}) where id=${id}`;
     reserved=true;
    }),
    onAccepted:async()=>{accepted=true;},
    onRejected:async()=>{
     await sql()`update technical_runs set cost_usd=${priorCost},indicators=indicators||jsonb_build_object('review_accounting',${sql().json({state:"not_submitted"} as never)}) where id=${id} and ai_status='reserved'`;
     reserved=false;
    },
   });
   const u=response.usage;
   // Missing usage is not zero usage. Keep the budget reservation but never approve a decision on unverified accounting.
   if(!u||!hasReportedUsage(u)){
    const diagnostic=responseDiagnostic("decision",response)??"decision_usage_unverified";
    console.error("[technical.review]",{runId:id,agentId:s.id,diagnostic});
    return await setStatus("failed",{state:"unverified",diagnostic});
   }
   const cost=costUsd({input_tokens:u.input_tokens,cached_tokens:u.input_tokens_details?.cached_tokens??0,cache_write_tokens:u.input_tokens_details?.cache_write_tokens??0,output_tokens:u.output_tokens,reasoning_tokens:u.output_tokens_details?.reasoning_tokens??0},pricing);
   let decision:z.infer<typeof outputSchema>|null=null;
   try{if(response.status==="completed"&&cost<=request.cap){const parsed=outputSchema.parse(JSON.parse(response.output_text));if(parsed.action==="hold"||parsed.action===signal||(directional&&parsed.action==="flat"))decision=parsed;}}catch{/* invalid output */}
   const fresh=await technicalSettings(s.id),latest=await getConfig(exp!.id);
   const freshHash=fingerprint({frequency:fresh.frequency,mandate:fresh.mandate,risk:fresh.risk_profile,exposure:Number(fresh.max_exposure),model:fresh.model,effort:fresh.reasoning_effort});
   const valid=allowed()&&fresh.monitoring_enabled&&fresh.ai_enabled&&!latest.config.kill_switch&&!flags.hardKillSwitch()&&latest.config.agent_enabled&&freshHash===request.policyHash&&await latestWindow();
   const status=decision?(valid?"completed":"expired"):"rejected";
   const diagnostic=decision?(valid?undefined:"decision_expired_or_policy_changed"):responseDiagnostic("decision",response)??(cost>request.cap?"cost_cap_exceeded":"invalid_output_or_signal");
   const accounting:ReviewAccounting={state:"confirmed",...(diagnostic?{diagnostic}:{})};
   // Cost, status, decision and diagnostic become visible in the same update.
   await sql()`update technical_runs set ai_status=${status},ai_decision=${sql().json((decision?{...decision,reviewed_at:new Date().toISOString(),max_exposure:request.exposure,audit_protocol:"paired-v1"}:null) as never)},cost_usd=${priorCost+Math.max(0,cost)},model=${response.model},indicators=indicators||jsonb_build_object('review_accounting',${sql().json(accounting as never)}) where id=${id}`;
   if(status==="rejected")console.error("[technical.review]",{runId:id,agentId:s.id,diagnostic});
   if(status==="completed")console.info("[technical.review.completed]",{runId:id,agentId:s.id,frequency:s.frequency,barEnd:row.bar_end});
   return {status,...(diagnostic?{diagnostic}:{})};
  }catch(e){
   if(e instanceof WorkflowPending)return {pending:true,stopReason:e.message};
   const diagnostic=failureCode(e);
   await logError("technical.review",Error(diagnostic),{runId:id,agentId:s.id});
   // An accepted response can be recovered by ID on a later invocation; never submit it again.
   if(accepted)return {pending:true,stopReason:"accepted_response_finalization_pending"};
   return setStatus("failed",{state:reserved?"unverified":"not_submitted",diagnostic});
  }
 });
}
export async function monitorJohn(now=new Date(),s?:TechnicalSettings,deadline=Date.now()+420_000){
 s??=await technicalSettings();
 if(!s.monitoring_enabled)return {skipped:"John pausado"};
 const exp=await getCurrentExperiment();if(!exp||exp.status!=="active")return {skipped:"Experimento no activo"};
 const {config}=await getConfig(exp.id);if(config.kill_switch)return {skipped:"kill switch"};
 const window=await technicalWindow(s.frequency,now);
 let created:{id:string;signal:string;barEnd:string;aiRequested:boolean;mode:string}|null=null;
 let skipped=window?"Vela ya registrada":"Fuera de ventana de velas completas";
 // Capture every eligible new candle before servicing the review queue.
 if(window){
  const exists=await sql()`select 1 from technical_runs where agent_id=${s.id} and frequency=${s.frequency} and bar_end=${window.barEnd}`;
  if(!exists.length){
   const history=await technicalHistory(s.frequency,now);
   if(history){
    const features=indicators(history.bars),structural=indicators(history.daily),signal=technicalSignal(features,structural);
    const [position]=directionalEnabled(s.id)?await sql()<{shares:string;cash:string;target:string;mark_price:string|null;last_mark_at:string|null}[]>`select shares,cash,target,mark_price,last_mark_at::text from technical_paper_books where strategy=${s.id}`:[];
    const payload={version:directionalEnabled(s.id)?DIRECTIONAL_VERSION:"john-v1.0",...(position?{position}:{}),symbol:"SPY",frequency:s.frequency,barEnd:history.barEnd,feed:history.feed,features,structural,recent:history.bars.slice(-40),policy:{mandate:s.mandate,risk_profile:s.risk_profile,max_exposure:exposureCap(s.id,s.frequency,Number(s.max_exposure)),model:s.model,effort:s.reasoning_effort},signal};
    const prior=await sql()<{signal:string;version:string;bar_end:string}[]>`select signal,indicators->>'version' version,bar_end::text from technical_runs where agent_id=${s.id} and frequency=${s.frequency} and bar_end<${history.barEnd} order by bar_end desc limit 1`;
    const newDirectionalSession=directionalEnabled(s.id)&&(!prior[0]||prior[0].version!==DIRECTIONAL_VERSION||(s.frequency!=="daily"&&nyDate(new Date(prior[0].bar_end))!==nyDate(new Date(history.barEnd))));
    const event=newDirectionalSession||s.frequency==="hourly"||window.isFinal||(signal!=="hold"&&signal!==prior[0]?.signal);
    const [row]=await sql()<{id:string}[]>`insert into technical_runs(agent_id,frequency,bar_end,indicators,signal,ai_status) values(${s.id},${s.frequency},${history.barEnd},${sql().json(payload as never)},${signal},${s.ai_enabled&&event?"pending":"not_requested"}) on conflict(agent_id,frequency,bar_end) do nothing returning id`;
    if(row)created={id:row.id,signal,barEnd:history.barEnd,aiRequested:s.ai_enabled&&event,mode:"internal_paper"};
   }else skipped="Sin vela completa nueva en sesión";
  }
 }
 const [unfinished]=await sql()<{id:string;indicators:object;signal:string;bar_end:string}[]>`select id,indicators,signal,bar_end::text from technical_runs where agent_id=${s.id} and frequency=${s.frequency} and ai_status in ('pending','busy','reserved') order by case ai_status when 'reserved' then 0 else 1 end,bar_end desc limit 1`;
 if(unfinished){
  const resumed=await review(unfinished.id,s,unfinished.indicators,unfinished.signal,deadline);
  return {...(created??{id:unfinished.id,barEnd:unfinished.bar_end}),review:resumed,reviewId:unfinished.id};
 }
 return created??{skipped};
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
 const payload={version:directionalEnabled(s.id)?DIRECTIONAL_VERSION:"john-v1.0",symbol:"SPY",frequency:"daily",barEnd,feed:"Último cierre real almacenado · ajustado",features:f,structural:f,recent:bars.slice(-40),policy:{mandate:s.mandate,risk_profile:s.risk_profile,max_exposure:exposureCap(s.id,s.frequency,Number(s.max_exposure)),model:s.model,effort:s.reasoning_effort},signal,bootstrap:true};
 const [row]=await sql()<{id:string}[]>`insert into public.technical_runs(agent_id,frequency,bar_end,indicators,signal,ai_status) values(${s.id},'daily',${barEnd},${sql().json(payload as never)},${signal},${s.ai_enabled?"pending":"not_requested"}) on conflict(agent_id,frequency,bar_end) do nothing returning id`;
 const evaluation=row&&s.ai_enabled?await review(row.id,s,payload,signal):null;
 return row?{id:row.id,signal,barEnd,review:evaluation}:null;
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
  await Promise.all((await technicalAgents()).filter(s=>s.monitoring_enabled).map(async s=>{
   try{const bootstrap=await bootstrapJohn(now,s);const analysis=await monitorJohn(now,s,now.getTime()+420_000);const detail={bootstrap,analysis};results[s.id]=detail;await cycleEvent(token,"analysis",s.id,detail,technicalReviewFailed(detail)?"error":bootstrap||!("skipped" in analysis)?"ok":"skipped");}
   catch(e){const detail={error:"Technical analysis failed"};results[s.id]=detail;try{await logError("technical.analysis",e,{cycleId:token,agentId:s.id});}catch{}await cycleEvent(token,"analysis",s.id,detail,"error");}
  }));
  const next=await paperStep("paper_after",new Date());
  return {paper,results,next};
 }finally{await sql()`update data_cache set expires_at=now() where key='lock:technical-cycle' and value->>'token'=${token}`;}
}

/** Re-evaluate a failed technical review only while its candle remains current.
 * Retain prior cost and outcome in the row, and give each attempt its own durable journal.
 */
export async function queueTechnicalRetry(id:string,actor:string){
 const exp=await getCurrentExperiment();
 if(!exp||exp.status!=="active"||exp.is_mock||flags.hardKillSwitch())throw Error("Experimento paper no habilitado");
 const {config}=await getConfig(exp.id);
 if(config.kill_switch||!config.agent_enabled||config.execution_mode!=="paper")throw Error("Agentes pausados");
 const [target]=await sql()<{agent_id:string}[]>`select agent_id from technical_runs where id=${id}`;
 if(!target)throw Error("Evaluación técnica no encontrada");
 return withAgentExecution("technical:"+target.agent_id,async()=>{
  const settings=await technicalSettings(target.agent_id);
  if(!settings.ai_enabled||!settings.monitoring_enabled)throw Error("Agente técnico pausado");
  const [r]=await sql()<{id:string;ai_status:string;ai_decision:unknown;bar_end:string;created_at:string;cost_usd:number;model:string|null;retry_attempt:number;prior_cost:number;retry_started:string|null;accounting:ReviewAccounting|null}[]>`select id,ai_status,ai_decision,bar_end::text,created_at::text,cost_usd::float8,model,coalesce((indicators->'manual_retry'->>'attempt')::int,0) retry_attempt,coalesce((indicators->'manual_retry'->>'prior_cost')::float8,0) prior_cost,indicators->'manual_retry'->>'started_at' retry_started,indicators->'review_accounting' accounting from technical_runs where agent_id=${target.agent_id} and frequency=${settings.frequency} order by bar_end desc,created_at desc limit 1`;
  if(!r||r.id!==id||!["failed","rejected"].includes(r.ai_status)||r.ai_decision!=null)throw Error("La ejecución ya cambió o contiene una decisión válida");
  const window=await technicalWindow(settings.frequency,new Date());
  if(!window||Date.parse(window.barEnd)!==Date.parse(r.bar_end))throw Error("La vela ya no está vigente; se requiere una nueva evaluación");
  const [pending]=await sql()`select 1 from technical_runs where agent_id=${target.agent_id} and ai_status in ('pending','busy','reserved') limit 1`;
  if(pending)throw Error("Hay otra evaluación pendiente");
  const previous=workflowJournal("technical-"+id+(r.retry_attempt?":retry:"+r.retry_attempt:""));
  const wire=await previous.get("response:review");
  const record=wire?JSON.parse(wire) as {state:string;id?:string}:null;
  // A known response can be reconciled without a new generation. Do not reuse any former decision.
  if(r.accounting?.state!=="confirmed"&&record?.state==="accepted"&&record.id){
   const settled=await retrieveSettledResponse(record.id,Date.now()+90_000);
   const actual=costUsd(settled.usage,pricingFor(settled.model));
   const accounting:ReviewAccounting={state:"confirmed",diagnostic:"prior_response_reconciled"};
   const [updated]=await sql()`update technical_runs set cost_usd=${r.prior_cost+actual},model=${settled.model},indicators=indicators||jsonb_build_object('review_accounting',${sql().json(accounting as never)}) where id=${id} and ai_status=${r.ai_status} returning id`;
   if(!updated)throw Error("La evaluación cambió durante la conciliación");
   r.cost_usd=r.prior_cost+actual;r.model=settled.model;r.accounting=accounting;
  }
  // Legacy failures may contain a reservation rather than reported usage. Never retry an unverified charge.
  if(!technicalRetrySafe(r.ai_status,r.accounting??undefined,record!==null&&record.state!=="rejected",Math.max(0,r.cost_usd-r.prior_cost)))throw Error("La solicitud de IA anterior requiere conciliación");
  const month=monthOf(nyDate());
  const [own]=await sql()<{n:number}[]>`select coalesce(sum(cost_usd),0)::float8 n from technical_runs where agent_id=${target.agent_id} and to_char(created_at at time zone 'America/New_York','YYYY-MM')=${month}`;
  const remaining=Math.min(Number(settings.max_run_usd),Number(settings.monthly_limit_usd)-Number(own?.n??0),config.budget.monthly_limit_usd-await aiCostForMonth(month),config.budget.max_run_cost_usd);
  if(remaining<=.01)throw Error("Presupuesto disponible insuficiente");
  const retry={attempt:r.retry_attempt+1,prior_cost:r.cost_usd,started_at:new Date().toISOString(),actor};
  const entry={attempt:r.retry_attempt,started_at:r.retry_started??r.created_at,status:r.ai_status,cost_usd:Math.max(0,r.cost_usd-r.prior_cost),model:r.model,accounting:r.accounting};
  const changed=await sql()`update technical_runs set ai_status='pending',indicators=indicators||jsonb_build_object('manual_retry',${sql().json(retry)},'review_accounting',jsonb_build_object('state','pending'),'retry_history',coalesce(indicators->'retry_history','[]'::jsonb)||jsonb_build_array(${sql().json(entry)})) where id=${id} and ai_status=${r.ai_status} and ai_decision is null returning id`;
  if(!changed.length)throw Error("La evaluación cambió; actualizá el listado");
  return {pending:true,stopReason:"manual_retry_queued"};
 });
}
