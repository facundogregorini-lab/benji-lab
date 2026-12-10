import "server-only";
import {randomUUID} from "node:crypto";
import {sql,logError} from "@/lib/db";
import {env} from "@/lib/env";
import {getJson,RateLimiter} from "@/lib/http";
import {companyFactsUrl} from "@/lib/integrations/sec/edgar";
import {extractFundamentals,valuation,type CompanyFacts} from "@/lib/integrations/sec/fundamentals";
import {alpacaPrices} from "@/lib/intelligence/sources/alpaca";
import {priceFeatures} from "@/lib/intelligence/screen";
import {historicalMembers,factorBacktest,type FactorBar,type FactorFrame,type FactorCandidate} from "./factor-backtest";
import source from "./training-data/sp500-2026.json";
const protocols=[{kind:"fundamental",protocol:"buffy-pit-factor-proxy-v1"},{kind:"hybrid",protocol:"cliff-pit-factor-proxy-v1"}] as const;
async function ready(){
 const [s]=await sql()< {enabled:boolean;busy:boolean}[]>`select (select enabled from training_settings where id) as enabled,exists(select 1 from data_cache where key like 'lock:%' and key<>'lock:training-lab' and expires_at>now()) or exists(select 1 from job_runs where status='running' and started_at>now()-interval '20 minutes') as busy`;
 return s?.enabled&&!s.busy;
}
export async function runFactorTraining(){
 if(!await ready())return {status:"skipped",reason:"paused or operational process active"};
 const token=randomUUID();
 const lock=await sql()`insert into data_cache(key,value,source,expires_at) values ('lock:training-lab',${sql().json({token})},'training-lock',now()+interval '10 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!lock.length)return {status:"skipped",reason:"training already running"};
 const cutoff=source.coverageEnd,claims:{id:string;kind:"fundamental"|"hybrid";protocol:string}[]=[];
 const results:Record<string,string>={};
 let coverage:unknown=null;
 try{
  for(const p of protocols){
   const [r]=await sql()< {id:string}[]>`insert into training_runs(kind,protocol,data_cutoff,status) values(${p.kind},${p.protocol},${cutoff},'running') on conflict(kind,protocol,data_cutoff) do update set status='running',started_at=now(),finished_at=null,error=null where training_runs.status='failed' or (training_runs.status='running' and training_runs.started_at<now()-interval '15 minutes') returning id`;
   if(r)claims.push({...p,id:r.id});else results[p.kind]="unchanged";
  }
  if(!claims.length)return {status:"finished",results,aiCostUsd:0};
  const bars=await sql()<FactorBar[]>`select symbol,date::text,open::float8,close::float8,volume::float8 from price_bars where adjustment='all' and not is_mock and date>='2025-11-03' and date<=${cutoff} order by symbol,date`;
  const histories=new Map<string,FactorBar[]>();for(const b of bars){const a=histories.get(b.symbol)??[];a.push(b);histories.set(b.symbol,a);}
  const dates=(histories.get("SPY")??[]).map(b=>b.date),evaluation=dates.filter(d=>d>="2026-03-02");
  if(evaluation.length<120||evaluation.at(-1)!==cutoff)throw Error("Insufficient adjusted SPY evaluation coverage");
  const frames:FactorFrame[]=[];
  for(const tradeDate of evaluation.filter((d,i)=>i===0||d.slice(0,7)!==evaluation[i-1].slice(0,7))){
   const signalDate=dates[dates.indexOf(tradeDate)-1];if(!signalDate)throw Error("Missing signal date");
   frames.push({signalDate,tradeDate,members:historicalMembers(signalDate),candidates:[]});
  }
  const keys=new Set(frames.flatMap(f=>f.members));
  const identifiers=await sql()< {symbol:string;cik:string}[]>`select symbol,cik from company_identifiers where cik is not null`;
  const byCik=new Map<string,string[]>();for(const i of identifiers){if(!keys.has(i.symbol)||!/^\d{1,10}$/.test(i.cik))continue;const k=i.cik.padStart(10,"0"),a=byCik.get(k)??[];a.push(i.symbol);byCik.set(k,a);}
  const rawByDate=new Map<string,Map<string,number>>();
  for(const f of frames){
   if(!await ready())throw Error("Operational priority: training interrupted");
   const stored=await sql()< {symbol:string;close:number}[]>`select symbol,close::float8 from price_bars where adjustment='raw' and not is_mock and date=${f.signalDate}`;
   const prices=new Map(stored.map(b=>[b.symbol,b.close]));
   const missing=f.members.filter(s=>!prices.has(s));
   // Only fetch the historical signal-date closes needed for valuation, never production storage.
   for(let i=0;i<missing.length;i+=100){
    const chunk=missing.slice(i,i+100);
    const fetched=await alpacaPrices.getDailyBars(chunk,f.signalDate,f.signalDate,"raw");
    for(const b of fetched){if(b.date===f.signalDate&&b.close>0)prices.set(b.symbol,b.close);}
   }
   rawByDate.set(f.signalDate,prices);
  }
  const userAgent=env().SEC_USER_AGENT;if(!userAgent)throw Error("SEC user agent not configured");
  const limiter=new RateLimiter(150);
  const issuerEntries=[...byCik.entries()];
  let succeeded=0,failed=0;
  const started=Date.now();
  for(let i=0;i<issuerEntries.length;i+=8){
   if(i%64===0&&!await ready())throw Error("Operational priority: training interrupted");
   if(Date.now()-started>240_000)throw Error("SEC acquisition time budget exhausted; no incomplete run promoted");
   await Promise.all(issuerEntries.slice(i,i+8).map(async ([cik,symbols])=>{
    let facts:CompanyFacts;
    try{facts=await getJson<CompanyFacts>(companyFactsUrl(cik),{headers:{"User-Agent":userAgent,Accept:"application/json"}},{limiter,timeoutMs:12000,retries:1});if(String(facts.cik).padStart(10,"0")!==cik)throw Error("CIK mismatch");succeeded++;}
    catch{failed++;return;}
    for(const f of frames){
     const applicable=symbols.filter(s=>f.members.includes(s));if(!applicable.length)continue;
     const data=extractFundamentals(facts,f.signalDate);
     if(!data.latestFiled||data.latestFiled>f.signalDate||!data.latestPeriodEnd||data.latestPeriodEnd>f.signalDate)continue;
     for(const symbol of applicable){
      const raw=rawByDate.get(f.signalDate)?.get(symbol);if(!raw||raw<=0)continue;
      const history=(histories.get(symbol)??[]).filter(b=>b.date<=f.signalDate);
      if(history.length<64||history.at(-1)?.date!==f.signalDate)continue;
      const features=priceFeatures(symbol,history);if(!features)continue;
      const val=valuation(data,raw,f.signalDate);
      const c:FactorCandidate={symbol,issuer:cik,asOf:f.signalDate,latestFiled:data.latestFiled,sector:"unclassified",price:{...features,r12m1m:features.r3m},fcfYield:val.fcfYield,earningsYield:val.earningsYield,operatingMargin:data.derived.operatingMargin,roe:data.derived.roe,debtToEquity:data.derived.debtToEquity,revenueGrowthYoY:data.derived.revenueGrowthYoY};
      f.candidates.push(c);
     }
    }
   }));
  }
  coverage={source:source.source,sourceBlobSha:source.sourceBlobSha,anchor:source.anchor,secIssuersSucceeded:succeeded,secIssuersFailed:failed,secIssuersRequested:issuerEntries.length,frames:frames.map(f=>({signalDate:f.signalDate,tradeDate:f.tradeDate,members:f.members.length,candidates:f.candidates.length,rawPriceCount:rawByDate.get(f.signalDate)?.size??0}))};
  for(const c of claims){
   try{
    const result={...factorBacktest(frames,bars,evaluation,c.kind,10,.8),coverageAudit:coverage};
    await sql().begin(async tx=>{
     await tx`update training_runs set result=${sql().json(result as never)},status='completed',finished_at=now() where id=${c.id}`;
     await tx`insert into training_learnings(run_id,finding,evidence) select id,'Proxy de factores: comparar retorno, riesgo, cobertura y sesgo de supervivencia antes de promover',result-'points' from training_runs where id=${c.id} on conflict do nothing`;
    });results[c.kind]="completed";
   }catch(e){await sql()`update training_runs set status='failed',finished_at=now(),error=${String(e).slice(0,1000)},result=${sql().json({coverageAudit:coverage} as never)} where id=${c.id}`;results[c.kind]="failed";}
  }
  return {status:"finished",results,aiCostUsd:0,coverage};
 }catch(e){for(const c of claims)if(!results[c.kind]){await sql()`update training_runs set status='failed',finished_at=now(),error=${String(e).slice(0,1000)} where id=${c.id} and status='running'`;results[c.kind]="failed";}await logError("factor-training",e);return {status:"failed",results,error:String(e).slice(0,300)};}
 finally{await sql()`update data_cache set expires_at=now() where key='lock:training-lab' and value->>'token'=${token}`;}
}
