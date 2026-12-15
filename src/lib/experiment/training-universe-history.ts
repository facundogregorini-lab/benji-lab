import "server-only";
import {randomUUID} from "node:crypto";
import {sql} from "@/lib/db";
import {researchSql} from "@/lib/db/research";
import {legacyResearchAdmission} from "@/lib/infra/neon-usage";
import {alpacaData} from "@/lib/integrations/alpaca/client";
import {barDate,type Bar} from "@/lib/integrations/alpaca/data";
import {env} from "@/lib/env";
import {HttpError} from "@/lib/http";
import {fetchCompanyTickers,fetchCompanyFacts} from "@/lib/integrations/sec/edgar";
import {extractFundamentals} from "@/lib/integrations/sec/fundamentals";
import {tradingDays} from "@/lib/calendar/market";
import {addDays} from "@/lib/calendar/time";
import membership from "./training-data/sp500-2015-2026.json";
const PRICE="sp500_daily_10y_v2",SEC="sp500_sec_pit_10y_v1";
const END="2026-12-08";
const universe=[...new Set(membership.years.flatMap(y=>[...y.base,...y.events.flatMap(e=>e.add)]))].sort();
type Task={dataset:string;chunk_key:string};
async function ready(){
 const [r]=await sql()<{ready:boolean}[]>`select coalesce((select enabled from training_settings where id),false) and not exists(select 1 from data_cache where key like 'lock:%' and key<>'lock:training-lab' and expires_at>now()) and not exists(select 1 from job_runs where status='running' and started_at>now()-interval '20 minutes') as ready`;return !!r?.ready;
}
function priceKeys(){const out:string[]=[];for(let y=2016;y<=2026;y++)for(let i=0;i<Math.ceil(universe.length/25);i++)out.push(y+":"+String(i).padStart(2,"0"));return out;}
async function seed(dataset:string,keys:string[]){
 await (await researchSql())`insert into research.training_history_tasks(dataset,chunk_key,status) select ${dataset},unnest(${keys}::text[]),'pending' on conflict do nothing`;
}
async function save(t:Task,payload:unknown,observations:number,source:string){
 await (await researchSql()).begin(async tx=>{
  await tx`insert into research.training_history_chunks(dataset,chunk_key,source,payload,observations) values(${t.dataset},${t.chunk_key},${source},${sql().json(payload as never)},${observations}) on conflict do nothing`;
  await tx`update research.training_history_tasks set status='completed',attempts=attempts+1,error=null,updated_at=now() where dataset=${t.dataset} and chunk_key=${t.chunk_key}`;
 });
}
async function fail(t:Task,e:unknown){
 if((t.dataset===SEC||t.dataset==="sp500_sec_first_frame_v1")&&e instanceof HttpError&&e.status===404){
  await (await researchSql())`update research.training_history_tasks set status='unavailable',attempts=attempts+1,error='SEC companyfacts HTTP 404; no XBRL data returned; not imputed',updated_at=now() where chunk_key=${t.chunk_key} and dataset in (${SEC},'sp500_sec_first_frame_v1') and status<>'completed'`;return;
 }
 await (await researchSql())`update research.training_history_tasks set status='failed',attempts=attempts+1,error=${String(e).slice(0,500)},updated_at=now() where dataset=${t.dataset} and chunk_key=${t.chunk_key}`;}
async function prices(symbols:string[],start:string,end:string,adjustment:"all"|"raw",full=false){
 const rows:{symbol:string;date:string;open:number;close:number;volume:number;high?:number;low?:number;vwap?:number|null}[]=[];
 const seen=new Set<string>();let token:string|undefined;
 const rejected:{symbol:string;date:string;reason:string}[]=[];
 for(let i=0;i<50;i++){
  const data=await alpacaData<{bars:Record<string,Bar[]>|null;next_page_token:string|null}>("/v2/stocks/bars",{symbols:symbols.join(","),timeframe:"1Day",start:start+"T00:00:00Z",end:end+"T23:59:00Z",adjustment,feed:"sip",asof:"-",limit:10000,page_token:token});
  for(const [symbol,bars] of Object.entries(data.bars??{})){
   if(!symbols.includes(symbol))throw Error("Unexpected symbol");
   for(const b of bars){const date=barDate(b);if(date<start||date>end)continue;if(![b.o,b.h,b.l,b.c,b.v].every(Number.isFinite)||b.l<=0||b.h<Math.max(b.o,b.c,b.l)||b.l>Math.min(b.o,b.c)||b.v<0){rejected.push({symbol,date,reason:"Invalid OHLCV"});continue;}rows.push({symbol,date,open:b.o,close:b.c,volume:b.v,...(full?{high:b.h,low:b.l,vwap:Number.isFinite(b.vw)&&b.vw!>0?b.vw:null}:{})});}
  }
  if(!data.next_page_token){const unique=new Map(rows.map(b=>[b.symbol+"|"+b.date,b]));return {rows:[...unique.values()],rejected};}
  if(seen.has(data.next_page_token))throw Error("Repeated provider page token");seen.add(data.next_page_token);token=data.next_page_token;
 }
 throw Error("Pagination bound exceeded");
}
export async function runUniverseHistory(maxPrice=6,maxSec=10){
 const admission=await legacyResearchAdmission();if(!admission.allowed)return {status:"skipped",reason:admission.reason};
 if(!Number.isInteger(maxPrice)||maxPrice<0||maxPrice>96||!Number.isInteger(maxSec)||maxSec<0||maxSec>160)throw Error("Invalid task budget");
 if(!await ready())return {status:"skipped",reason:"Operational priority or paused"};
 const token=randomUUID(),lock=await sql()`insert into data_cache(key,value,source,expires_at) values('lock:training-lab',${sql().json({token})},'training-lock',now()+interval '10 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!lock.length)return {status:"skipped",reason:"Training already running"};
 const results:Record<string,unknown>={};const started=Date.now();
 try{
  await seed(PRICE,priceKeys());
  // A current ticker map is only a candidate identity source, never proof of historical identity.
  let ids:{payload:{symbol:string;cik:string}[]}[]=await (await researchSql())<{payload:{symbol:string;cik:string}[]}[]>`select payload from research.training_history_chunks where dataset='sp500_identity_candidates_v1' and chunk_key='sec-current'`;
  if(!ids.length&&maxSec>0){
   const map=await fetchCompanyTickers();const payload=universe.flatMap(symbol=>{const v=map.get(symbol);return v?[{symbol,cik:v.cik}]:[];});
   await (await researchSql())`insert into research.training_history_chunks(dataset,chunk_key,source,payload,observations) values('sp500_identity_candidates_v1','sec-current','SEC current ticker map; historical identity NOT verified',${sql().json(payload)},${payload.length}) on conflict do nothing`;ids=[{payload}];
  }
  const historical=await (await researchSql())<{symbol:string;cik:string}[]>`select distinct e->>'symbol' as symbol,e->>'cik' as cik from research.training_history_chunks cross join lateral jsonb_array_elements(payload) e where dataset='sp500_identity_sec345_v1'`;
  const mapped=[...new Map([...(ids[0]?.payload??[]),...historical].map(x=>[x.symbol+"|"+x.cik,x])).values()];
  if(mapped.length)await seed(SEC,[...new Set(mapped.map(x=>x.cik))]);
  const tasks=await (await researchSql())<Task[]>`select dataset,chunk_key from research.training_history_tasks where dataset=${PRICE} and status not in ('completed','unavailable') and attempts<3 order by attempts,chunk_key limit ${maxPrice}`;
  for(let i=0;i<tasks.length;i+=4){
   if(Date.now()-started>150_000||!await ready())break;
   await Promise.all(tasks.slice(i,i+4).map(async t=>{try{
    const [year,index]=t.chunk_key.split(":");const symbols=universe.slice(Number(index)*25,Number(index)*25+25),start=year+"-01-01",end=year==="2026"?END:year+"-12-31";
    const a=await prices(symbols,start,end,"all"),b=await prices(symbols,start,end,"raw");const adjusted=a.rows,raw=b.rows;
    const coverage=symbols.map(symbol=>({symbol,adjusted:adjusted.filter(b=>b.symbol===symbol).length,raw:raw.filter(b=>b.symbol===symbol).length}));
    // A completed fetch is not proof of complete data; missing symbols are explicit.
    await save(t,{symbols,start,end,adjusted,raw,coverage,asof:"-",rejected:{adjusted:a.rejected,raw:b.rejected}},adjusted.length+raw.length,"Alpaca SIP raw and adjusted; literal historical ticker, asof=-");
   }catch(e){await fail(t,e);}}));
  }
  if(maxSec&&mapped.length&&env().SEC_USER_AGENT&&await ready()){
   const calendar=await tradingDays("2016-12-01",END);
   const signalDates=["2016-12-07",...calendar.filter((d,i)=>i+1<calendar.length&&d.date.slice(0,7)!==calendar[i+1].date.slice(0,7)).map(d=>d.date)];
   // Earlier archived frames omitted the first December 2016 rebalance; preserve originals and fill that missing frame separately.
   await (await researchSql())`insert into research.training_history_tasks(dataset,chunk_key,status) select 'sp500_sec_first_frame_v1',unnest(${[...new Set(mapped.map(x=>x.cik))]}::text[]),'pending' on conflict do nothing`;
   await (await researchSql())`update research.training_history_tasks f set status='unavailable',error=s.error,updated_at=now() from research.training_history_tasks s where s.dataset=${SEC} and s.status='unavailable' and f.dataset='sp500_sec_first_frame_v1' and f.chunk_key=s.chunk_key and f.status<>'completed'`;
   const tasks=await (await researchSql())<Task[]>`select dataset,chunk_key from research.training_history_tasks where dataset=${SEC} and status not in ('completed','unavailable') and attempts<3 order by attempts,chunk_key limit ${maxSec}`;
   for(let i=0;i<tasks.length;i+=8){
    if(Date.now()-started>220_000||!await ready())break;
    await Promise.all(tasks.slice(i,i+8).map(async t=>{try{
     const facts=await fetchCompanyFacts(t.chunk_key);if(String(facts.cik).padStart(10,"0")!==t.chunk_key)throw Error("CIK mismatch");
     // Conservative previous-day cutoff avoids using filings on the signal day itself.
     const frames=signalDates.map(signalDate=>{const f=extractFundamentals(facts,addDays(signalDate,-1));return {signalDate,latestFiled:f.latestFiled,latestPeriodEnd:f.latestPeriodEnd,derived:f.derived,ttm:f.ttm,balance:f.balance};});
     await save(t,{cik:t.chunk_key,symbols:mapped.filter(x=>x.cik===t.chunk_key).map(x=>x.symbol),frames},frames.length,"SEC EDGAR filed-date reconstruction; ticker identity evidence stored separately");
     await save({dataset:"sp500_sec_first_frame_v1",chunk_key:t.chunk_key},{cik:t.chunk_key,frame:frames[0]},1,"SEC EDGAR filed-date reconstruction, first signal");
    }catch(e){await fail(t,e);}}));
   }
  }
  if(maxSec&&await ready()&&Date.now()-started<200000){
   const missing=await (await researchSql())<Task[]>`select t.dataset,t.chunk_key from research.training_history_tasks t join research.training_history_chunks c on c.dataset=${SEC} and c.chunk_key=t.chunk_key where t.dataset='sp500_sec_first_frame_v1' and t.status not in ('completed','unavailable') and t.attempts<3 order by t.chunk_key limit ${maxSec}`;
   for(const t of missing){
    if(Date.now()-started>220000||!await ready())break;
    try{const facts=await fetchCompanyFacts(t.chunk_key);if(String(facts.cik).padStart(10,"0")!==t.chunk_key)throw Error("CIK mismatch");const f=extractFundamentals(facts,"2016-12-06");await save(t,{cik:t.chunk_key,frame:{signalDate:"2016-12-07",latestFiled:f.latestFiled,latestPeriodEnd:f.latestPeriodEnd,derived:f.derived,ttm:f.ttm,balance:f.balance}},1,"SEC EDGAR filed-date reconstruction, first signal");}catch(e){await fail(t,e);}
   }
  }
  const progress=await (await researchSql())`select dataset,status,count(*)::int as chunks from research.training_history_tasks where dataset in (${PRICE},${SEC}) group by dataset,status order by dataset,status`;
  results.progress=progress;results.historicalSymbols=universe.length;results.currentIdentityCandidates=mapped.length;return {status:"finished",results,aiCostUsd:0};
 }finally{await sql()`update data_cache set expires_at=now() where key='lock:training-lab' and value->>'token'=${token}`;}
}

/** Separate archive: never change the frozen baseline. No inferred VWAP or missing bars. */
export async function runFullOhlcHistory(maxPrice=32){
 const admission=await legacyResearchAdmission();if(!admission.allowed)return {status:"skipped",reason:admission.reason};
 const dataset="sp500_ohlcvw_10y_v1";
 if(!Number.isInteger(maxPrice)||maxPrice<1||maxPrice>96)throw Error("Invalid batch limit");
 if(!await ready())return {status:"skipped"};
 const token=randomUUID(),lock=await sql()`insert into data_cache(key,value,source,expires_at) values('lock:training-lab',${sql().json({token})},'training-lock',now()+interval '10 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!lock.length)return {status:"skipped"};
 try{
  await seed(dataset,priceKeys());
  const tasks=await (await researchSql())<Task[]>`select dataset,chunk_key from research.training_history_tasks where dataset=${dataset} and status<>'completed' and attempts<3 order by attempts,chunk_key limit ${maxPrice}`;
  const startTime=Date.now();
  for(let i=0;i<tasks.length;i+=4){
   if(Date.now()-startTime>170000||!await ready())break;
   await Promise.all(tasks.slice(i,i+4).map(async t=>{try{
    const [year,index]=t.chunk_key.split(":"),symbols=universe.slice(Number(index)*25,Number(index)*25+25),start=year+"-01-01",end=year==="2026"?END:year+"-12-31";
    const a=await prices(symbols,start,end,"all",true);
    // Retain original vendor fields; record missing VWAP without replacement.
    const missingVwap=a.rows.filter(b=>b.vwap===null).length;
    await save(t,{symbols,start,end,bars:a.rows,rejected:a.rejected,missingVwap,asof:"-"},a.rows.length,"Alpaca SIP adjusted full OHLCV and reported VWAP");
   }catch(e){await fail(t,e);}}));
  }
  const progress=await (await researchSql())`select status,count(*)::int chunks from research.training_history_tasks where dataset=${dataset} group by status`;
  return {status:"finished",progress,aiCostUsd:0};
 }finally{await sql()`update data_cache set expires_at=now() where key='lock:training-lab' and value->>'token'=${token}`;}
}
