import "server-only";
import {inflateRawSync} from "node:zlib";
import {randomUUID} from "node:crypto";
import {sql} from "@/lib/db";
import {researchSql} from "@/lib/db/research";
import {legacyResearchAdmission} from "@/lib/infra/neon-usage";
import {env} from "@/lib/env";
import {fetchWithRetry,RateLimiter} from "@/lib/http";
import membership from "./training-data/sp500-2015-2026.json";
const DATASET="sp500_identity_sec345_v1";
const symbols=new Set(membership.years.flatMap(y=>[...y.base,...y.events.flatMap(e=>e.add)]));
const quarters=Array.from({length:43},(_,i)=>({year:2016+Math.floor(i/4),q:1+i%4})).map(x=>x.year+"q"+x.q);
const limiter=new RateLimiter(300);
// Read only the SUBMISSION.tsv entry. Never extract paths or other filing data.
export function submissionText(zip:Buffer){
 const min=Math.max(0,zip.length-65557);let end=-1;
 for(let i=zip.length-22;i>=min;i--){if(zip.readUInt32LE(i)===0x06054b50&&i+22+zip.readUInt16LE(i+20)===zip.length){end=i;break;}}
 if(end<0)throw Error("Invalid ZIP end record");
 const count=zip.readUInt16LE(end+10),offset=zip.readUInt32LE(end+16);
 if(count>100||offset>=end)throw Error("Invalid ZIP directory");
 let p=offset;
 for(let i=0;i<count;i++){
  if(p+46>end||zip.readUInt32LE(p)!==0x02014b50)throw Error("Invalid central directory");
  const flags=zip.readUInt16LE(p+8),method=zip.readUInt16LE(p+10),size=zip.readUInt32LE(p+20),rawSize=zip.readUInt32LE(p+24),nameLength=zip.readUInt16LE(p+28),extra=zip.readUInt16LE(p+30),comment=zip.readUInt16LE(p+32),local=zip.readUInt32LE(p+42);
  if(p+46+nameLength+extra+comment>end)throw Error("Invalid directory entry");
  const name=zip.toString("utf8",p+46,p+46+nameLength);p+=46+nameLength+extra+comment;
  if(!/(^|\/)submission\.tsv$/i.test(name))continue;
  if(flags&1||rawSize>64*1024*1024||size>32*1024*1024||local+30>offset||zip.readUInt32LE(local)!==0x04034b50)throw Error("Unsupported ZIP entry");
  const start=local+30+zip.readUInt16LE(local+26)+zip.readUInt16LE(local+28);
  if(start+size>offset)throw Error("ZIP entry out of bounds");
  const data=zip.subarray(start,start+size);
  const out=method===0?data:method===8?inflateRawSync(data,{maxOutputLength:64*1024*1024}):null;
  if(!out||out.length!==rawSize)throw Error("ZIP size or compression mismatch");
  return out.toString("utf8");
 }
 throw Error("SUBMISSION.tsv not found");
}
function dateIso(raw:string){
 const s=raw.trim();
 if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s;
 const m=s.match(/^(\d{1,2})-([A-Z]{3})-(\d{4})$/i);
 if(m){const month=["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"].indexOf(m[2].toUpperCase())+1;if(month>0)return m[3]+"-"+String(month).padStart(2,"0")+"-"+m[1].padStart(2,"0");}
 return null;
}
export function parseIssuerEvidence(tsv:string,allowed=symbols){
 const [header,...lines]=tsv.replace(/^\uFEFF/,"").split(/\r?\n/),cols=header.split("\t").map(s=>s.trim().toUpperCase());
 const ticker=cols.indexOf("ISSUERTRADINGSYMBOL"),cik=cols.indexOf("ISSUERCIK"),date=cols.indexOf("FILING_DATE"),acc=cols.indexOf("ACCESSION_NUMBER");
 if([ticker,cik,date,acc].some(i=>i<0))throw Error("Missing SEC submission columns");
 const evidence=new Map<string,{symbol:string;cik:string;first:string;last:string;count:number;accession:string}>();
 for(const line of lines){
  if(!line)continue;const row=line.split("\t");
  const s=(row[ticker]??"").trim().toUpperCase().replaceAll("-","."),id=(row[cik]??"").trim(),d=dateIso(row[date]??""),a=(row[acc]??"").trim();
  if(!allowed.has(s)||!/^\d{1,10}$/.test(id)||!d||!/^\d{10}-\d{2}-\d{6}$/.test(a))continue;
  const padded=id.padStart(10,"0"),key=s+"|"+padded,prev=evidence.get(key);
  if(!prev)evidence.set(key,{symbol:s,cik:padded,first:d,last:d,count:1,accession:a});
  else{prev.count++;if(d<prev.first){prev.first=d;prev.accession=a;}if(d>prev.last)prev.last=d;}
 }
 if(!evidence.size)throw Error("No matching issuer evidence");
 return [...evidence.values()];
}
async function ready(){
 const [r]=await sql()<{ready:boolean}[]>`select coalesce((select enabled from training_settings where id),false) and not exists(select 1 from data_cache where key like 'lock:%' and key<>'lock:training-lab' and expires_at>now()) and not exists(select 1 from job_runs where status='running' and started_at>now()-interval '20 minutes') as ready`;return !!r?.ready;
}
export async function runIdentityHistory(maxChunks=3){
 const admission=await legacyResearchAdmission();if(!admission.allowed)return {status:"skipped",reason:admission.reason};
 if(!Number.isInteger(maxChunks)||maxChunks<1||maxChunks>8)throw Error("Invalid chunk limit");
 if(!await ready())return {status:"skipped",reason:"Operational priority or paused"};
 const ua=env().SEC_USER_AGENT;if(!ua)return {status:"skipped",reason:"SEC user agent missing"};
 const token=randomUUID(),lock=await sql()`insert into data_cache(key,value,source,expires_at) values('lock:training-lab',${sql().json({token})},'training-lock',now()+interval '10 minutes') on conflict(key) do update set value=excluded.value,expires_at=excluded.expires_at where data_cache.expires_at<now() returning key`;
 if(!lock.length)return {status:"skipped",reason:"Training running"};
 try{
  await (await researchSql())`insert into research.training_history_tasks(dataset,chunk_key,status) select ${DATASET},unnest(${quarters}::text[]),'pending' on conflict do nothing`;
  const tasks=await (await researchSql())<{chunk_key:string}[]>`select chunk_key from research.training_history_tasks where dataset=${DATASET} and status<>'completed' and (attempts<3 or (chunk_key in ('2026q2','2026q3') and error='Error: SEC HTTP 404')) order by attempts,chunk_key limit ${maxChunks}`;
  const started=Date.now();
  for(const t of tasks){
   if(Date.now()-started>200000||!await ready())break;
   let url="https://www.sec.gov/files/structureddata/data/insider-transactions-data-sets/"+t.chunk_key+"_form345.zip";
   try{
    let response=await fetchWithRetry(url,{headers:{"User-Agent":ua,Accept:"application/zip"}},{limiter,timeoutMs:30000,retries:1});
    if(response.status===404){await response.body?.cancel();url="https://www.sec.gov/files/datastandardsinnovation/data/insider-transactions-data-sets/"+t.chunk_key+"_form345.zip";response=await fetchWithRetry(url,{headers:{"User-Agent":ua,Accept:"application/zip"}},{limiter,timeoutMs:30000,retries:1});}
    if(!response.ok)throw Error("SEC archive HTTP "+response.status+" at "+url);
    const declared=Number(response.headers.get("content-length")??0);if(declared>32*1024*1024)throw Error("Archive too large");
    const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>32*1024*1024)throw Error("Archive too large");
    const evidence=parseIssuerEvidence(submissionText(bytes));
    await (await researchSql()).begin(async tx=>{
     await tx`insert into research.training_history_chunks(dataset,chunk_key,source,payload,observations) values(${DATASET},${t.chunk_key},${url},${sql().json(evidence)},${evidence.length}) on conflict do nothing`;
     await tx`update research.training_history_tasks set status='completed',attempts=attempts+1,error=null,updated_at=now() where dataset=${DATASET} and chunk_key=${t.chunk_key}`;
    });
   }catch(e){await (await researchSql())`update research.training_history_tasks set status='failed',attempts=attempts+1,error=${String(e).slice(0,500)},updated_at=now() where dataset=${DATASET} and chunk_key=${t.chunk_key}`;}
  }
  const progress=await (await researchSql())`select status,count(*)::int as chunks from research.training_history_tasks where dataset=${DATASET} group by status`;
  return {status:"finished",progress,aiCostUsd:0};
 }finally{await sql()`update data_cache set expires_at=now() where key='lock:training-lab' and value->>'token'=${token}`;}
}
