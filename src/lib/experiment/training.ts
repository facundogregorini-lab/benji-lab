import "server-only";
import {historicalAdmission} from "@/lib/infra/neon-usage";
import {randomUUID} from "node:crypto";
import {sql,logError} from "@/lib/db";
import {nyParts,addDays} from "@/lib/calendar/time";
import {dailyHistory,intradayHistory} from "@/lib/technical/data";
import {hourlyBacktest} from "@/lib/technical/hourly-backtest";
import {tradingDays} from "@/lib/calendar/market";
import {backtest} from "@/lib/technical/indicators";

export async function trainingAuditSummary(){
 return sql()`select distinct on(kind,protocol) kind,protocol,data_cutoff::text,status,ai_cost_usd::float8,result-'daily'-'points'-'rebalances'-'coverageAudit'-'partitions'-'settlementAudit' as summary,error from training_runs order by kind,protocol,data_cutoff desc,started_at desc`;
}
export async function runTraining(now=new Date(), options:{trigger?:"cron"|"manual"}={}){
 const admission=await historicalAdmission();
 if(!admission.allowed)return {status:"skipped",reason:admission.reason};
 const manual=options.trigger==="manual";
 const p=nyParts(now);
 // Only weekends / late night. Production is never required to acquire this lock.
 if(!manual&&p.weekday!==0&&p.weekday!==6&&p.hour>=5&&p.hour<21)return {status:"skipped",reason:"production priority"};
 const [settings]=await sql()< {enabled:boolean}[]>`select enabled from training_settings where id`;
 if(!settings?.enabled)return {status:"skipped",reason:"paused"};
 const [busy]=await sql()< {busy:boolean}[]>`select exists(select 1 from data_cache where key like 'lock:%' and key<>'lock:training-lab' and expires_at>now()) or exists(select 1 from job_runs where status='running' and started_at>now()-interval '20 minutes') as busy`;
 if(busy?.busy)return {status:"skipped",reason:"operational job active"};
 const token=randomUUID();
 const lock=await sql()`insert into data_cache(key,value,source,expires_at) values ('lock:training-lab',${sql().json({token})},'training-lock',now()+interval '10 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!lock.length)return {status:"skipped",reason:"training running"};
 try{
  // Manual runs may use today only after the regular NYSE close plus a one-hour buffer.
  const cutoff=p.hour>=(manual?17:21)?p.date:addDays(p.date,-1);
  const [row]=await sql()< {d:string|null}[]>`select max(date)::text d from price_bars where symbol='SPY' and adjustment='all' and not is_mock and date<=${cutoff}`;
  if(!row?.d)return {status:"skipped",reason:"no data"};
  const results:Record<string,string>={};
  async function claim(kind:string,protocol:string,date:string){
   const [run]=await sql()< {id:string}[]>`insert into training_runs(kind,protocol,data_cutoff,status) values(${kind},${protocol},${date},'running') on conflict(kind,protocol,data_cutoff) do update set status='running',started_at=now(),finished_at=null,error=null where training_runs.status='failed' or (training_runs.status='running' and training_runs.started_at<now()-interval '15 minutes') returning id`;
   return run?.id;
  }
  async function fail(id:string,e:unknown){await sql()`update training_runs set status='failed',finished_at=now(),error=${String(e).slice(0,2000)} where id=${id}`;await logError("training",e,{run:id});}
  const ed=await claim("ed_statistical","ed-price-rank-walkforward-v1",row.d);
  if(ed){try{
   await sql().begin(async tx=>{
    await tx`set local statement_timeout='45s'`;
    await tx`update training_runs set result=training_ed_walkforward(${row.d}::date),status='completed',finished_at=now() where id=${ed}`;
    await tx`insert into training_learnings(run_id,finding,evidence) select id,'Ed: evaluar calibración y señales antes de promover',result-'daily' from training_runs where id=${ed} on conflict do nothing`;
   });results.ed="completed";
  }catch(e){await fail(ed,e);results.ed="failed";}}else results.ed="unchanged";
  // Check priority again before fetching external data.
  const [active]=await sql()< {busy:boolean;enabled:boolean}[]>`select exists(select 1 from data_cache where key like 'lock:%' and key<>'lock:training-lab' and expires_at>now()) or exists(select 1 from job_runs where status='running' and started_at>now()-interval '20 minutes') as busy,(select enabled from training_settings where id) as enabled`;
  if(active?.busy||!active?.enabled)return {status:"partial",results};
  const john=await claim("john_daily","john-fixed-rule-2023-v1",row.d);
  if(john){try{
   const bars=await dailyHistory("2016-01-01",new Date(Math.min(now.getTime()-16*60_000,Date.parse(row.d+"T23:59:00Z"))));
   if(!bars[0]||bars[0].t.slice(0,10)>"2016-01-08")throw Error("SPY adjusted history incomplete: expected data from January 2016");
   if(bars.at(-1)?.t.slice(0,10)!==row.d)throw Error("SPY adjusted data not complete at cutoff");
   const result={...backtest(bars,"2023-01-01",10),source:"Alpaca SIP / adjusted all",limitations:["Fixed deterministic filter, not LLM decisions.","Next-open simulation, 10 bps each side, zero cash yield.","Historical proxy; does not reproduce live feed delays or prove alpha."]};
   await sql().begin(async tx=>{
    await tx`update training_runs set result=${sql().json(result)},status='completed',finished_at=now() where id=${john}`;
    await tx`insert into training_learnings(run_id,finding,evidence) select id,'John Diario: revisar retorno y drawdown frente a controles',result-'points' from training_runs where id=${john} on conflict do nothing`;
   });results.john="completed";
  }catch(e){await fail(john,e);results.john="failed";}}else results.john="unchanged";
  const [ready]=await sql()< {busy:boolean;enabled:boolean}[]>`select exists(select 1 from data_cache where key like 'lock:%' and key<>'lock:training-lab' and expires_at>now()) or exists(select 1 from job_runs where status='running' and started_at>now()-interval '20 minutes') as busy,(select enabled from training_settings where id) as enabled`;
  if(ready?.busy||!ready?.enabled)return {status:"partial",results};
  const hourly=await claim("john_hourly","john-hourly-fixed-2025-v1",row.d);
  if(hourly){try{
   const end=new Date(Math.min(now.getTime()-16*60_000,Date.parse(row.d+"T23:59:00Z")));
   const start="2025-12-01",warmup=addDays(start,-120);
   const [daily,raw,sessions]=await Promise.all([dailyHistory("2024-01-01",end),intradayHistory(warmup,end),tradingDays(warmup,row.d)]);
   if(daily.at(-1)?.t.slice(0,10)!==row.d)throw Error("Daily history incomplete at cutoff");
   const result=hourlyBacktest(raw,daily,sessions,start,10);
   if(result.end!==row.d)throw Error("Intraday history incomplete at cutoff");
   await sql().begin(async tx=>{
    await tx`update training_runs set result=${sql().json(result)},status='completed',finished_at=now() where id=${hourly}`;
    await tx`insert into training_learnings(run_id,finding,evidence) select id,'John Intradiario: revisar resultado neto y latencia frente a controles',result-'points' from training_runs where id=${hourly} on conflict do nothing`;
   });results.hourly="completed";
  }catch(e){await fail(hourly,e);results.hourly="failed";}}else results.hourly="unchanged";
  return {status:"finished",cutoff:row.d,results,aiCostUsd:0};
 }finally{await sql()`update data_cache set expires_at=now() where key='lock:training-lab' and value->>'token'=${token}`;}
}
