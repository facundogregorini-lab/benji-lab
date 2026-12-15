import "server-only";
import {randomUUID} from "node:crypto";
import {sql} from "@/lib/db";
import {researchSql} from "@/lib/db/research";
import {legacyResearchAdmission} from "@/lib/infra/neon-usage";
import {priceFeatures,scoreUniverse} from "@/lib/intelligence/screen";
import {factorBacktest,type FactorBar,type FactorCandidate,type FactorFrame,type MergerSettlement} from "./factor-backtest";
import {historicalMembersLong} from "./training-history";
import {edLongBacktest} from "./ed-long-backtest";
import issuerEvidence from "./training-data/sec-issuer-evidence.json";
import type {Bar} from "../technical/indicators";
import {addDays} from "../calendar/time";
const START="2016-12-08",END="2026-12-08",PRICE="sp500_daily_10y_v2",SEC="sp500_sec_pit_10y_v1",FIRST="sp500_sec_first_frame_v1",IDENTITY="sp500_identity_sec345_v1";
type Filing={signalDate:string;latestFiled:string|null;latestPeriodEnd:string|null;derived:{freeCashFlowTtm:number|null;operatingMargin:number|null;roe:number|null;debtToEquity:number|null;revenueGrowthYoY:number|null};ttm:Record<string,{value:number;filed:string;end:string}|null>;balance:Record<string,{value:number;filed:string;end:string}|null>};
type Identity={symbol:string;cik:string;first:string;last:string;count:number};
const ratio=(a:number|null|undefined,b:number|null|undefined)=>a==null||b==null||!Number.isFinite(a)||!Number.isFinite(b)||b===0?null:a/b;
async function ready(){
 const [s]=await sql()<{ready:boolean}[]>`select coalesce((select enabled from training_settings where id),false) and not exists(select 1 from data_cache where key like 'lock:%' and key<>'lock:training-lab' and expires_at>now()) and not exists(select 1 from job_runs where status='running' and started_at>now()-interval '20 minutes') as ready`;return !!s?.ready;
}
async function completeDataset(dataset:string,expected?:number,allowUnavailable=false){
 const [r]=await (await researchSql())<{n:number;done:number}[]>`select count(*)::int n,count(*) filter(where status='completed' or (${allowUnavailable} and status='unavailable'))::int done from research.training_history_tasks where dataset=${dataset}`;
 return r.n>0&&r.n===r.done&&(expected===undefined||r.n===expected);
}
async function claim(kind:string,protocol:string){
 const [r]=await sql()<{id:string}[]>`insert into training_runs(kind,protocol,data_cutoff,status) values(${kind},${protocol},${END},'running') on conflict(kind,protocol,data_cutoff) do update set status='running',started_at=now(),finished_at=null,error=null where training_runs.status='failed' or (training_runs.status='running' and training_runs.started_at<now()-interval '15 minutes') returning id`;return r?.id;
}
async function save(id:string,result:unknown){await sql()`update training_runs set status='completed',result=${sql().json(result as never)},finished_at=now() where id=${id}`;}
async function fail(id:string,e:unknown){await sql()`update training_runs set status='failed',error=${String(e).slice(0,1000)},finished_at=now() where id=${id}`;}
function issuerAt(evidence:Identity[],date:string,symbol:string){
 // Require affirmative evidence of the ticker/CIK relationship before the signal;
 // no inference from the current SEC ticker list or a later filing.
 const recent=evidence.filter(e=>e.first<date&&e.last>=addDays(date,-370));
 const ids=[...new Set(recent.map(e=>e.cik))];
 const verified=issuerEvidence.records.filter(e=>e.symbol===symbol&&e.from<date&&date<=e.to);
 const proven=[...new Set(verified.map(e=>e.cik))];
 if(proven.length>1)return null;
 if(ids.length===1)return proven.length===1&&proven[0]!==ids[0]?null:{cik:ids[0],source:null};
 if(proven.length===1)return {cik:proven[0],source:verified[0].source};
 return null;
}
export async function runDecadeReplay(){
 const admission=await legacyResearchAdmission();if(!admission.allowed)return {status:"skipped",reason:admission.reason};
 if(!await ready())return {status:"skipped",reason:"Operational priority or paused"};
 if(!await completeDataset(PRICE,352))return {status:"skipped",reason:"Historical prices not yet fully fetched"};
 const [done]=await sql()<{n:number}[]>`select count(*)::int n from training_runs where status='completed' and protocol in ('ed-price-rank-walkforward-10y-v1','buffy-pit-factor-proxy-10y-v1','cliff-pit-factor-proxy-10y-v1') and data_cutoff=${END}`;
 if(done.n===3)return {status:"unchanged",reason:"All fixed decade protocols complete"};
 const token=randomUUID(),lock=await sql()`insert into data_cache(key,value,source,expires_at) values('lock:training-lab',${sql().json({token})},'training-lock',now()+interval '10 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!lock.length)return {status:"skipped",reason:"Training running"};
 const result:Record<string,unknown>={};
 try{
  const [spyChunk]=await (await researchSql())<{payload:Bar[]}[]>`select payload from research.training_history_chunks where dataset='spy_daily_10y_v1'`;
  if(!spyChunk)throw Error("Missing SPY calendar");
  const spy=spyChunk.payload.filter(b=>b.t.slice(0,10)<=END).map(b=>({symbol:"SPY",date:b.t.slice(0,10),open:b.o,close:b.c,volume:b.v}));
  const dates=spy.map(b=>b.date).filter(d=>d>=START);
  if(dates[0]!==START||dates.at(-1)!==END)throw Error("Incomplete evaluation dates");
  const priceBars:FactorBar[]=[],raw=new Map<string,number>();
  const corporateRaw=new Map<string,FactorBar>();
  const monthSignals=new Set(dates.filter((d,i)=>i===0||d.slice(0,7)!==dates[i-1].slice(0,7)).map(d=>spy[spy.findIndex(b=>b.date===d)-1].date));
  // Fetch bounded year chunks; store raw close only for actual rebalance signals.
  for(let year=2016;year<=2026;year++){
   if(!await ready())return {status:"partial",reason:"Operational priority"};
   const chunks=await (await researchSql())<{payload:{adjusted:FactorBar[];raw:FactorBar[]}}[]>`select payload from research.training_history_chunks where dataset=${PRICE} and chunk_key like ${year+":%"} order by chunk_key`;
   if(chunks.length!==32)throw Error("Incomplete year "+year);
   for(const c of chunks){for(const b of c.payload.adjusted)priceBars.push(b);for(const b of c.payload.raw){if(monthSignals.has(b.date))raw.set(b.symbol+"|"+b.date,b.close);if((b.symbol==="CELG"&&b.date==="2019-11-20")||(b.symbol==="BMY"&&b.date==="2019-11-21")||(b.symbol==="CTRA"&&b.date==="2026-05-06")||(b.symbol==="DVN"&&b.date==="2026-05-07"))corporateRaw.set(b.symbol+"|"+b.date,b);}}
  }
  const ed=await claim("ed_statistical","ed-price-rank-walkforward-10y-v1");
  if(ed){try{
   const r=edLongBacktest(priceBars,spy,historicalMembersLong,START,END,.8);
   if(r.test_sessions!==dates.length||r.first_test!==START||r.last_test!==END)throw Error("Incomplete Ed evaluation");
   await save(ed,r);result.ed={status:"completed",sessions:r.test_sessions,predictions:r.test_predictions,accuracy:r.accuracy,brier:r.brier,baseBrier:r.base_brier,selected:r.selected_signals,minCoverage:r.minCoverage};
  }catch(e){await fail(ed,e);result.ed={status:"failed",error:String(e)};}}else result.ed={status:"unchanged"};
  if(!await ready())return {status:"partial",result};
  if(!await completeDataset(IDENTITY,43)||!await completeDataset(SEC,undefined,true)||!await completeDataset(FIRST,undefined,true)){return {status:"partial",result,reason:"SEC identity/fundamental acquisition incomplete"};}
  const ids=await (await researchSql())<{payload:Identity[]}[]>`select payload from research.training_history_chunks where dataset=${IDENTITY}`;
  const bySymbol=new Map<string,Identity[]>();for(const {payload} of ids)for(const e of payload){const a=bySymbol.get(e.symbol)??[];a.push(e);bySymbol.set(e.symbol,a);}
  const filings=new Map<string,Filing>();
  const ciks=await (await researchSql())<{chunk_key:string}[]>`select chunk_key from research.training_history_chunks where dataset=${SEC} order by chunk_key`;
  for(let i=0;i<ciks.length;i+=25){
   if(!await ready())return {status:"partial",result};
   const keys=ciks.slice(i,i+25).map(c=>c.chunk_key);
   const chunks=await (await researchSql())<{payload:{cik:string;frames:Filing[]}}[]>`select payload from research.training_history_chunks where dataset=${SEC} and chunk_key=any(${keys}::text[])`;
   for(const {payload} of chunks)for(const f of payload.frames)filings.set(payload.cik+"|"+f.signalDate,f);
   const initial=await (await researchSql())<{payload:{cik:string;frame:Filing}}[]>`select payload from research.training_history_chunks where dataset=${FIRST} and chunk_key=any(${keys}::text[])`;
   for(const {payload} of initial)filings.set(payload.cik+"|"+payload.frame.signalDate,payload.frame);
  }
  const repairedGrowth=new Map<string,number>();
  const supplements=await (await researchSql())<{payload:{cik:string;recovered:{signalDate:string;growth:number;current:{filed:string;end:string};prior:{filed:string;end:string}}[]}}[]>`select payload from research.training_history_chunks where dataset in ('sp500_sec_revenue_repair_v1','sp500_sec_revenue_repair_v2') order by dataset asc`;
  for(const {payload} of supplements)for(const f of payload.recovered)if(Number.isFinite(f.growth)&&f.current.filed<f.signalDate&&f.prior.filed<f.signalDate&&f.current.end<f.signalDate&&f.prior.end<f.signalDate){const k=payload.cik+"|"+f.signalDate;if(!repairedGrowth.has(k))repairedGrowth.set(k,f.growth);}
  const histories=new Map<string,FactorBar[]>();for(const b of priceBars){const a=histories.get(b.symbol)??[];a.push(b);histories.set(b.symbol,a);}for(const a of histories.values())a.sort((x,y)=>x.date.localeCompare(y.date));
  const frames:FactorFrame[]=[];
  const identityRepairs:{symbol:string;signalDate:string;cik:string;source:string}[]=[];
  const audits:{signalDate:string;members:number;identity:number;filing:number;priced:number;eligible:number}[]=[];
  for(const tradeDate of dates.filter((d,i)=>i===0||d.slice(0,7)!==dates[i-1].slice(0,7))){
   const signalDate=spy[spy.findIndex(b=>b.date===tradeDate)-1].date,universe=historicalMembersLong(signalDate),candidates:FactorCandidate[]=[];
   let identity=0,filing=0,priced=0;
   const recentCalendar=spy.filter(b=>b.date<=signalDate).slice(-64).map(b=>b.date);
   for(const symbol of universe){
    const resolved=issuerAt(bySymbol.get(symbol)??[],signalDate,symbol);if(!resolved)continue;const {cik,source}=resolved;if(source)identityRepairs.push({symbol,signalDate,cik,source});identity++;
    const f=filings.get(cik+"|"+signalDate);if(!f?.latestFiled||!f.latestPeriodEnd||f.latestFiled>=signalDate||f.latestPeriodEnd>=signalDate)continue;
    const sourced=[...Object.values(f.ttm),...Object.values(f.balance)].filter(x=>x!==null);
    if(sourced.some(x=>x!.filed>=signalDate||x!.end>=signalDate))continue;
    filing++;
    const close=raw.get(symbol+"|"+signalDate),history=(histories.get(symbol)??[]).filter(b=>b.date<=signalDate).slice(-253);
    if(!close||close<=0||history.length<64||history.at(-1)?.date!==signalDate)continue;
    if(history.slice(-64).some((b,i)=>b.date!==recentCalendar[i]))continue;
    const features=priceFeatures(symbol,history);if(!features)continue;priced++;
    const marketCap=f.balance.sharesOutstanding?.value?f.balance.sharesOutstanding.value*close:null;
    candidates.push({symbol,issuer:cik,asOf:signalDate,latestFiled:f.latestFiled,sector:"unclassified",price:{...features,r12m1m:features.r3m},fcfYield:ratio(f.derived.freeCashFlowTtm,marketCap),earningsYield:ratio(f.ttm.netIncome?.value,marketCap),operatingMargin:f.derived.operatingMargin,roe:f.derived.roe,debtToEquity:f.derived.debtToEquity,revenueGrowthYoY:f.derived.revenueGrowthYoY??repairedGrowth.get(cik+"|"+signalDate)??null});
   }
   const eligible=scoreUniverse(candidates).filter(r=>r.scores.value!=null&&r.scores.quality!=null&&r.scores.growth!=null).length;
   audits.push({signalDate,members:universe.length,identity,filing,priced,eligible});frames.push({signalDate,tradeDate,members:universe,candidates});
  }
  const coverage={identityRepairs,identityRepairCount:identityRepairs.length,recoveredRevenueInputs:repairedGrowth.size,frames:audits,minIdentity:Math.min(...audits.map(a=>a.identity/a.members)),minEligible:Math.min(...audits.map(a=>a.eligible/a.members))};
  const celg=corporateRaw.get("CELG|2019-11-20"),bmy=corporateRaw.get("BMY|2019-11-21");
  const ctra=corporateRaw.get("CTRA|2026-05-06"),dvn=corporateRaw.get("DVN|2026-05-07");
  if(!celg||!bmy||!ctra||!dvn)throw Error("Missing real raw corporate settlement prices");
  const settlements:MergerSettlement[]=[{date:"2019-11-21",symbol:"CELG",lastDate:"2019-11-20",successor:"BMY",sharesPerShare:1,cashPerShare:50,rightsPerShare:1,rightsFirstTrade:2.30,rawLastClose:celg.close,rawSuccessorOpen:bmy.open,source:"https://www.sec.gov/Archives/edgar/data/14272/000114036119021048/ex99_1.htm",rightsSource:"https://www.sec.gov/Archives/edgar/data/14272/000001427220000082/bmy-20191231x10xk.htm"},{date:"2026-05-07",symbol:"CTRA",lastDate:"2026-05-06",successor:"DVN",sharesPerShare:.70,cashPerShare:0,rightsPerShare:0,rightsFirstTrade:0,rawLastClose:ctra.close,rawSuccessorOpen:dvn.open,source:"https://www.sec.gov/Archives/edgar/data/1090012/000119312526211971/d799973d8k.htm",rightsSource:"https://www.sec.gov/Archives/edgar/data/1090012/000119312526334340/dvn-20260630.htm"}];
  for(const [kind,protocol] of [["fundamental","buffy-pit-factor-proxy-10y-v1"],["hybrid","cliff-pit-factor-proxy-10y-v1"]] as const){
   if(!await ready())return {status:"partial",result};
   const id=await claim(kind,protocol);if(!id){result[kind]={status:"unchanged"};continue;}
   try{const r=factorBacktest(frames,[...priceBars,...spy],dates,kind,10,.8,settlements);if(r.sessions!==dates.length||r.start!==START||r.end!==END)throw Error("Incomplete factor replay");await save(id,{...r,methodology:protocol,coverageAudit:coverage,limitations:[...r.limitations,"Historical issuer evidence required before each signal, filing cutoff previous calendar day.","Monthly 70/30 fixed hybrid unchanged; no optimization."]});result[kind]={status:"completed",sessions:r.sessions,metrics:r.metrics,minCoverage:r.minCoverage};}
   catch(e){await sql()`update training_runs set status='failed',error=${String(e).slice(0,1000)},result=${sql().json({coverageAudit:coverage} as never)},finished_at=now() where id=${id}`;result[kind]={status:"failed",error:String(e),minEligible:coverage.minEligible};}
  }
  return {status:"finished",result,aiCostUsd:0};
 }finally{await sql()`update data_cache set expires_at=now() where key='lock:training-lab' and value->>'token'=${token}`;}
}
