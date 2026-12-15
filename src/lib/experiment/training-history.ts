import "server-only";
import {randomUUID} from "node:crypto";
import {sql} from "@/lib/db";
import {researchSql} from "@/lib/db/research";
import {legacyResearchAdmission} from "@/lib/infra/neon-usage";
import {dailyHistory,intradayHistory} from "@/lib/technical/data";
import {tradingDays} from "@/lib/calendar/market";
import {nyDate,nyMinutes,parseHHMM,addDays} from "@/lib/calendar/time";
import {backtest,validBars,type Bar} from "@/lib/technical/indicators";
import {hourlyBacktest} from "@/lib/technical/hourly-backtest";
import membership from "./training-data/sp500-2015-2026.json";
export const HISTORY_START="2016-01-01", EVAL_START="2016-12-10", HISTORY_END="2026-12-10";
export function historicalMembersLong(date:string){
 if(date<membership.coverageStart||date>membership.coverageEnd)throw Error("Membership out of coverage");
 const y=membership.years.find(x=>x.year===Number(date.slice(0,4)));if(!y)throw Error("Missing membership year");
 const members=new Set(y.base);
 for(const e of y.events){if(e.date>date)break;for(const s of e.remove)if(!members.delete(s))throw Error("Membership removal mismatch");for(const s of e.add){if(members.has(s))throw Error("Membership addition mismatch");members.add(s);}}
 return [...members].sort();
}
async function ready(){
 const [r]=await sql()<{ready:boolean}[]>`select coalesce((select enabled from training_settings where id),false) and not exists(select 1 from data_cache where key like 'lock:%' and key<>'lock:training-lab' and expires_at>now()) and not exists(select 1 from job_runs where status='running' and started_at>now()-interval '20 minutes') as ready`;
 return !!r?.ready;
}
function monthKeys(){
 const keys:string[]=[];for(let y=2016;y<=2026;y++)for(let m=1;m<=12;m++){const key=y+"-"+String(m).padStart(2,"0");if(key<"2016-08"||key>HISTORY_END.slice(0,7))continue;keys.push(key);}return keys;
}
async function save(dataset:string,key:string,bars:Bar[]){
 await (await researchSql()).begin(async tx=>{
  await tx`insert into research.training_history_chunks(dataset,chunk_key,source,payload,observations) values(${dataset},${key},'Alpaca SIP adjusted all',${sql().json(bars as never)},${bars.length}) on conflict(dataset,chunk_key) do nothing`;
  await tx`insert into research.training_history_tasks(dataset,chunk_key,status,attempts) values(${dataset},${key},'completed',1) on conflict(dataset,chunk_key) do update set status='completed',attempts=training_history_tasks.attempts+1,error=null,updated_at=now()`;
 });
}
async function failure(dataset:string,key:string,e:unknown){
 await (await researchSql())`insert into research.training_history_tasks(dataset,chunk_key,status,attempts,error) values(${dataset},${key},'failed',1,${String(e).slice(0,500)}) on conflict(dataset,chunk_key) do update set status='failed',attempts=training_history_tasks.attempts+1,error=excluded.error,updated_at=now()`;
}
async function claim(kind:string,protocol:string){
 const [r]=await sql()<{id:string}[]>`insert into training_runs(kind,protocol,data_cutoff,status) values(${kind},${protocol},${HISTORY_END},'running') on conflict(kind,protocol,data_cutoff) do update set status='running',started_at=now(),finished_at=null,error=null where training_runs.status='failed' or (training_runs.status='running' and training_runs.started_at<now()-interval '15 minutes') returning id`;return r?.id;
}
async function complete(id:string,result:unknown){
 await sql()`update training_runs set result=${sql().json(result as never)},status='completed',finished_at=now() where id=${id}`;
}
export async function runLongHistory(maxChunks=4){
 const admission=await legacyResearchAdmission();if(!admission.allowed)return {status:"skipped",reason:admission.reason};
 if(!Number.isInteger(maxChunks)||maxChunks<1||maxChunks>24)throw Error("Invalid chunk budget");
 if(!await ready())return {status:"skipped",reason:"Operational priority or paused"};
 const [completedRuns]=await sql()<{n:number}[]>`select count(*)::int n from training_runs where status='completed' and protocol in ('john-fixed-rule-10y-v1','john-hourly-fixed-10y-v1') and data_cutoff=${HISTORY_END}`;
 if(completedRuns.n===2)return {status:"unchanged",reason:"Both fixed SPY decade protocols already complete"};
 const token=randomUUID(),lock=await sql()`insert into data_cache(key,value,source,expires_at) values('lock:training-lab',${sql().json({token})},'training-lock',now()+interval '10 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!lock.length)return {status:"skipped",reason:"Training already running"};
 const dailyKey="2016-01_to_2026-12-10", dailyDataset="spy_daily_10y_v1",hourDataset="spy_15m_10y_v1",results:Record<string,unknown>={};
 try{
  const existing=await (await researchSql())<{payload:Bar[]}[]>`select payload from research.training_history_chunks where dataset=${dailyDataset} and chunk_key=${dailyKey}`;
  const cutoff=new Date(Math.min(Date.now()-20*60_000,Date.parse(HISTORY_END+"T23:59:00Z")));
  const daily=existing[0]?.payload??await dailyHistory(HISTORY_START,cutoff);
  const expected=await tradingDays(HISTORY_START,HISTORY_END),actual=new Set(daily.map(b=>b.t.slice(0,10)));
  if(expected.some(s=>!actual.has(s.date))||daily.length!==expected.length)throw Error("Daily history incomplete");
  if(!existing.length)await save(dailyDataset,dailyKey,daily);
  const dailyRun=await claim("john_daily","john-fixed-rule-10y-v1");
  if(dailyRun){try{const full=backtest(daily,EVAL_START,10);const partitions=["2016-12-10","2021-01-01","2023-01-01"].map((start,i)=>{const end=["2020-12-31","2022-12-31",HISTORY_END][i];return {label:["development","validation","previously observed evaluation"][i],...backtest(daily.filter(b=>b.t.slice(0,10)<=end),start,10),points:undefined};});const result={...full,sessions:full.points.length,partitions,source:"Alpaca SIP adjusted all / persistent research cache",limitations:["Fixed baseline, not LLM decisions. Historical evaluation includes previously observed years, not a fresh holdout.","Next open fills, 10 bps per side, zero cash yield.","Warm-up begins January 2016. First eligible trading session after the start boundary."]};await complete(dailyRun,result);results.daily={status:"completed",start:result.start,end:result.end,sessions:result.sessions,metrics:result.metrics};}catch(e){await sql()`update training_runs set status='failed',error=${String(e).slice(0,500)},finished_at=now() where id=${dailyRun}`;results.daily={status:"failed",error:String(e)};}}else results.daily={status:"unchanged"};
  const keys=monthKeys();
  await (await researchSql())`insert into research.training_history_tasks(dataset,chunk_key,status) select ${hourDataset},unnest(${keys}::text[]),'pending' on conflict do nothing`;
  const done=await (await researchSql())<{chunk_key:string}[]>`select chunk_key from research.training_history_chunks where dataset=${hourDataset}`;
  const completed=new Set(done.map(x=>x.chunk_key));
  const tasks=await (await researchSql())<{chunk_key:string}[]>`select chunk_key from research.training_history_tasks where dataset=${hourDataset} and status<>'completed' and attempts<3 order by attempts,chunk_key limit ${maxChunks}`;
  for(const task of tasks){
   if(!await ready())break;
   const key=task.chunk_key,start=key+"-01",next=new Date(Date.UTC(Number(key.slice(0,4)),Number(key.slice(5,7)),1)).toISOString().slice(0,10),end=next>HISTORY_END?HISTORY_END:addDays(next,-1);
   try{
    const sessions=await tradingDays(start,end),byDate=new Map(sessions.map(s=>[s.date,s]));
    const raw=await intradayHistory(start,new Date(Math.min(cutoff.getTime(),Date.parse(next>HISTORY_END?HISTORY_END+"T23:59:00Z":next+"T00:00:00Z"))));
    const bars=validBars(raw).filter(b=>{const d=new Date(b.t),s=byDate.get(nyDate(d));if(!s)return false;const m=nyMinutes(d),o=parseHHMM(s.open);return m>=o&&m+15<=parseHHMM(s.close)&&(m-o)%15===0;});
    const counts=new Map<string,number>();for(const b of bars){const date=nyDate(new Date(b.t));counts.set(date,(counts.get(date)??0)+1);}
    for(const s of sessions)if(counts.get(s.date)!==Math.floor((parseHHMM(s.close)-parseHHMM(s.open))/15))throw Error("Incomplete session "+s.date);
    await save(hourDataset,key,bars);completed.add(key);
   }catch(e){await failure(hourDataset,key,e);}
  }
  results.hourly={completedChunks:completed.size,totalChunks:keys.length};
  if(keys.every(k=>completed.has(k))&&await ready()){
   const id=await claim("john_hourly","john-hourly-fixed-10y-v1");
   if(id){try{
    const chunks=await (await researchSql())<{payload:Bar[]}[]>`select payload from research.training_history_chunks where dataset=${hourDataset} order by chunk_key`;
    const result=hourlyBacktest(chunks.flatMap(c=>c.payload),daily,expected,EVAL_START,10);
    if(result.end!==HISTORY_END||result.sessions!==expected.filter(s=>s.date>=EVAL_START).length)throw Error("Incomplete 10-year evaluation");
    await complete(id,{...result,source:"Alpaca SIP adjusted / persistent research cache",limitations:[...result.limitations,"Historical window includes previously observed years; not a fresh holdout."]});results.hourly={status:"completed",sessions:result.sessions,metrics:result.metrics};
   }catch(e){await sql()`update training_runs set status='failed',error=${String(e).slice(0,500)},finished_at=now() where id=${id}`;results.hourly={status:"failed",error:String(e)};}}
  }
  return {status:"finished",results,aiCostUsd:0};
 }finally{await sql()`update data_cache set expires_at=now() where key='lock:training-lab' and value->>'token'=${token}`;}
}
