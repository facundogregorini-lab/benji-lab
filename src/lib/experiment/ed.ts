import "server-only";
import {createHash,randomUUID} from "node:crypto";
import OpenAI from "openai";
import {z} from "zod";
import {sql,logError} from "@/lib/db";
import {env,flags} from "@/lib/env";
import {getConfig,getCurrentExperiment,getLatestUniverse,aiCostForMonth} from "@/lib/data/repo";
import {buildScreen,compactScreenRow,marketContext} from "@/lib/intelligence/context";
import {addDays,nyDate,nyMinutes,parseHHMM,monthOf} from "@/lib/calendar/time";
import {tradingDays,tradingDayInfo} from "@/lib/calendar/market";
import {pricingFor} from "@/lib/experiment/analysis";
import {getBenchySettings} from "./benchy-schedule";
import {costUsd,worstCaseCallCost} from "@/lib/agent/pricing";
export const PROTOCOL="ed-v1-relative-open-close";
export const ED_MODELS=["gpt-6.2-sol","gpt-6.2-astra"] as const;
const HORIZONS=[1,3,5] as const;
const N=24,MAX_OUTPUT=2400;
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
type Settings={enabled:boolean;monthly_cap_usd:number;daily_cap_usd:number};
type Snapshot={protocol:string;cutoff:string;session:string;symbols:string[];end_dates:Record<string,string>;market:unknown;assets:unknown[]};
const schema=z.object({predictions:z.array(z.object({symbol:z.string(),p1:z.number().int().min(0).max(100),p3:z.number().int().min(0).max(100),p5:z.number().int().min(0).max(100)})).length(N)});
const responseSchema={type:"object",additionalProperties:false,required:["predictions"],properties:{predictions:{type:"array",items:{type:"object",additionalProperties:false,required:["symbol","p1","p3","p5"],properties:{symbol:{type:"string"},p1:{type:"integer"},p3:{type:"integer"},p5:{type:"integer"}}}}}};
const instructions="Ed Lab, experimento prospectivo financiero. Estimá para CADA símbolo la probabilidad (entero 0–100) de que su retorno desde apertura de la sesión objetivo hasta cierre de 1, 3 y 5 sesiones respectivamente sea estrictamente superior al de SPY durante idéntico intervalo. p1, p3, p5. No predigas dirección absoluta. Usa únicamente evidencia congelada, no herramientas ni conocimiento de eventos futuros; datos faltantes son incertidumbre, no los inventes. Probabilidad 50 si no hay ventaja discernible. No maximices confianza; calibración es objetivo. Devuelve todos los símbolos exactamente una vez, sin extras, JSON solamente. No órdenes, no consejo de inversión.";
export async function scoreEd(){
 // Only fully completed sessions, sourced from the same adjusted OHLC convention.
 const today=nyDate(),session=await tradingDayInfo(today);
 const through=session&&nyMinutes()>=parseHHMM(session.close)+25?today:addDays(today,-1);
 const r=await sql()`update ed_predictions p set asset_return=b.close/a.open-1,benchmark_return=bc.close/ba.open-1,actual_up=(b.close/a.open>bc.close/ba.open),scored_at=now()
 from ed_runs r,price_bars a,price_bars b,price_bars ba,price_bars bc
 where p.run_id=r.id and r.status='completed' and p.scored_at is null and p.end_date<=${through}
 and a.symbol=p.symbol and a.date=r.session_date and b.symbol=p.symbol and b.date=p.end_date
 and ba.symbol='SPY' and ba.date=r.session_date and bc.symbol='SPY' and bc.date=p.end_date
 and a.adjustment='all' and b.adjustment='all' and ba.adjustment='all' and bc.adjustment='all'
 and not a.is_mock and not b.is_mock and not ba.is_mock and not bc.is_mock
 and a.open>0 and b.close>0 and ba.open>0 and bc.close>0`;
 return r.count;
}
async function frozenSession(today:string,cutoff:string,dates:string[]):Promise<Snapshot>{
 const [existing]=await sql()<{snapshot:Snapshot}[]>`select snapshot from ed_sessions where session_date=${today}`;
 if(existing)return existing.snapshot;
 const u=await getLatestUniverse(cutoff);if(!u||u.isMock)throw Error("No real universe at cutoff");
 const {rows}=await buildScreen(cutoff);
 // Deterministic daily sample, independent of predicted return; stratify by sector.
 const groups=new Map<string,typeof rows>();for(const r of rows){if(!r.price||String(r.price.lastDate).slice(0,10)!==cutoff)continue;const a=groups.get(r.sector)??[];a.push(r);groups.set(r.sector,a);}
 const lists=[...groups.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([,a])=>a.sort((x,y)=>hash(today+":"+x.symbol).localeCompare(hash(today+":"+y.symbol))));
 const chosen:typeof rows=[];while(chosen.length<N&&lists.some(a=>a.length)){for(const a of lists){if(a.length&&chosen.length<N)chosen.push(a.shift()!);}}
 if(chosen.length!==N)throw Error("Insufficient real data for fixed cohort");
 const names=new Map(u.members.map(m=>[m.symbol,m.name]));
 const snapshot:Snapshot={protocol:PROTOCOL,cutoff,session:today,symbols:chosen.map(r=>r.symbol),end_dates:Object.fromEntries(HORIZONS.map(h=>[String(h),dates[h-1]])),market:await marketContext(cutoff),assets:chosen.map(r=>compactScreenRow(r,names.get(r.symbol)))};
 // Snapshot is write-once and shared between all models.
 await sql()`insert into ed_sessions(session_date,cutoff_date,protocol,snapshot,input_hash) values(${today},${cutoff},${PROTOCOL},${sql().json(snapshot as never)},${hash(JSON.stringify(snapshot))}) on conflict do nothing`;
 const [stored]=await sql()<{snapshot:Snapshot}[]>`select snapshot from ed_sessions where session_date=${today}`;return stored.snapshot;
}
export async function runEd(){
 const scored=await scoreEd();
 const today=nyDate(),session=await tradingDayInfo(today);
 if(!session||nyMinutes()>=parseHHMM(session.open)-5)return {scored,skipped:"outside pre-open forecast window"};
 const [settings]=await sql()<Settings[]>`select enabled,monthly_cap_usd,daily_cap_usd from ed_settings where id`;
 const exp=await getCurrentExperiment();
 if(!settings?.enabled||!exp||exp.is_mock||exp.status!=="active"||!flags.hasOpenAI()||!flags.hasAlpaca()||flags.hardKillSwitch())return {scored,skipped:"paused or unavailable"};
 const {config}=await getConfig(exp.id);
 if(config.kill_switch||!config.agent_enabled)return {scored,skipped:"global pause"};
 const [prep]=await sql()<{status:string}[]>`select status from job_runs where job='prepare' and run_key=${today}`;
 if(prep?.status!=="succeeded")return {scored,skipped:"prepare not ready"};
 const days=await tradingDays(addDays(today,-14),addDays(today,20)),cutoff=days.filter(d=>d.date<today).at(-1)?.date,dates=days.filter(d=>d.date>=today).map(d=>d.date);
 if(!cutoff||dates.length<5)return {scored,skipped:"calendar unavailable"};
 const token=randomUUID();
 const lock=await sql()`insert into data_cache(key,value,source,expires_at) values ('lock:agent-analysis',${sql().json({token})},'analysis-lock',now()+interval '15 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!lock.length)return {scored,skipped:"AI motor busy"};
 try{
  const snapshot=await frozenSession(today,cutoff,dates),input=JSON.stringify(snapshot),results:Record<string,unknown>={};
  const client=new OpenAI({apiKey:env().OPENAI_API_KEY!,maxRetries:0,timeout:90000});
  for(const model of ED_MODELS){
   if(nyDate()!==today||nyMinutes()>=parseHHMM(session.open)-3)break;
   const [prior]=await sql()`select id from ed_runs where session_date=${today} and model_requested=${model}`;if(prior)continue;
   const [spent]=await sql()<{month:number;day:number}[]>`select coalesce(sum(cost_usd),0)::float8 month,coalesce(sum(cost_usd) filter(where session_date=${today}),0)::float8 day from ed_runs where to_char(session_date,'YYYY-MM')=${monthOf(today)}`;
   const lab=await getBenchySettings();
   if(!lab.enabled)break;
   const month=monthOf(today);
   const [research]=await sql()<{n:number}[]>`select (coalesce((select sum(ai_cost_usd) from training_runs where to_char(started_at at time zone 'America/Argentina/Buenos_Aires','YYYY-MM')=${month}),0)+coalesce((select sum(coalesce(actual_cost_usd,reserved_usd)) from training_ai_reviews where to_char(started_at at time zone 'America/Argentina/Buenos_Aires','YYYY-MM')=${month}),0)+coalesce((select sum(cost_usd) from benchy_audits where to_char(audit_date,'YYYY-MM')=${month}),0))::float8 n`;
   const remaining=Math.min(Number(settings.monthly_cap_usd)-spent.month,Number(settings.daily_cap_usd)-spent.day,lab.benchy_set_budget_usd-spent.day,lab.monthly_ai_budget_usd-spent.month-Number(research?.n??0),config.budget.monthly_limit_usd-await aiCostForMonth(month),config.budget.max_run_cost_usd);
   const pricing=pricingFor(model),text={format:{type:"json_schema" as const,name:"ed_predictions",schema:responseSchema,strict:true}};
   // Refuse requests whose conservative reservation would exceed any cap.
   const count=await client.responses.inputTokens.count({model,instructions,input,text});
   const reserve=worstCaseCallCost(count.input_tokens,MAX_OUTPUT,pricing);
   if(!Number.isFinite(reserve)||reserve>remaining||reserve<=0){results[model]={skipped:"budget",reserve};continue;}
   const [run]=await sql()<{id:string}[]>`insert into ed_runs(session_date,model_requested,cost_usd,input_tokens) values(${today},${model},${reserve},${count.input_tokens}) on conflict do nothing returning id`;
   if(!run)continue;
   try{
    const resp=await client.responses.create({model,instructions,input,text,reasoning:{effort:"low"},max_output_tokens:MAX_OUTPUT,store:false});
    const u=resp.usage,cost=u?costUsd({input_tokens:u.input_tokens??0,cached_tokens:u.input_tokens_details?.cached_tokens??0,cache_write_tokens:u.input_tokens_details?.cache_write_tokens??0,output_tokens:u.output_tokens??0,reasoning_tokens:u.output_tokens_details?.reasoning_tokens??0},pricing):reserve;
    await sql()`update ed_runs set cost_usd=${cost},model_resolved=${resp.model},response_id=${resp.id},output_tokens=${u?.output_tokens??null} where id=${run.id}`;
    if(resp.status!=="completed"||cost>remaining||nyDate()!==today||nyMinutes()>=parseHHMM(session.open))throw Error("Incomplete, over budget, or forecast after open");
    const parsed=schema.parse(JSON.parse(resp.output_text));
    const symbols=new Set(parsed.predictions.map(p=>p.symbol));if(symbols.size!==N||snapshot.symbols.some(s=>!symbols.has(s)))throw Error("Invalid symbol coverage");
    await sql().begin(async tx=>{
     for(const p of parsed.predictions)for(const h of HORIZONS){const probability=h===1?p.p1:h===3?p.p3:p.p5;await tx`insert into ed_predictions(run_id,symbol,horizon,probability,end_date) values(${run.id},${p.symbol},${h},${probability/100},${snapshot.end_dates[String(h)]})`;}
     await tx`update ed_runs set status='completed',finished_at=now() where id=${run.id}`;
    });
    results[model]={predictions:N*3,cost};
   }catch(e){await sql()`update ed_runs set status='failed',error=${(e as Error).message.slice(0,500)},finished_at=now() where id=${run.id}`;await logError("ed.run",e,{run:run.id});results[model]={error:"forecast failed"};}
  }
  return {scored,results};
 }finally{await sql()`update data_cache set expires_at=now() where key='lock:agent-analysis' and value->>'token'=${token}`;}
}
