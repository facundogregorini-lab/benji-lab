import "server-only";
import {researchSql} from "@/lib/db/research";
import {RESEARCH_PROJECT_ID} from "@/lib/db/research-policy";
import {neonInfrastructure} from "@/lib/infra/neon-usage";
import {alpacaData} from "@/lib/integrations/alpaca/client";
import {getCalendar} from "@/lib/integrations/alpaca/trading";
import {SYMBOLS,START,END,PROTOCOL,FIRST,partition,normalize,evaluate,digest,specId,oneChange,nextDeterministic,type Dataset,type Bar,type Proposal,type Result} from "./john-intraday";
export type Run={generation:number;spec_id:string;proposal:Proposal;status:string;result:Result|null;error:string|null;audit_status:string;audit:{summary:string;limitations:string[];actualCostUsd:number}|null;next_proposal:Proposal|null;audit_error:string|null};
export async function requireJohnResearchQuota(){if(!(await neonInfrastructure(RESEARCH_PROJECT_ID,true)).allowHistorical)throw Error("Research quota blocked");}
async function loadDataset(){
 const db=await researchSql();
 const [stored]=await db<{dataset_hash:string;payload:string}[]>`select dataset_hash,payload from research.john_intraday_inputs where protocol=${PROTOCOL}`;
 if(stored){const d=JSON.parse(stored.payload) as Dataset;if(d.sessions.length!==107||d.hash!==stored.dataset_hash||digest({sessions:d.sessions,panel:d.panel})!==d.hash)throw Error("Dataset integrity failed");return d;}
 const split=partition(await getCalendar(START,END));
 const sessions=[...split.development,...split.validation],end=sessions.at(-1)!.date;
 const data:Record<string,Bar[]>={};
 for(const symbol of SYMBOLS){
  const all=new Map<string,Bar>(),step=14*86400000,from=Date.parse(START+"T00:00:00Z"),until=Date.parse(end+"T23:59:59Z")+1000;
  for(let start=from;start<until;start+=step){
   const finish=Math.min(start+step,until)-1;let token:string|undefined;
   for(let page=0;page<10;page++){
    const res=await alpacaData<{bars:Bar[]|null;next_page_token:string|null}>(`/v2/stocks/${symbol}/bars`,{timeframe:"15Min",start:new Date(start).toISOString(),end:new Date(finish).toISOString(),feed:"sip",adjustment:"raw",limit:10000,sort:"asc",page_token:token});
    for(const b of res.bars??[]){
     const row={t:new Date(b.t).toISOString(),o:b.o,h:b.h,l:b.l,c:b.c,v:b.v},old=all.get(row.t);
     if(old&&digest(old)!==digest(row))throw Error("Conflicting duplicate Alpaca bar");
     all.set(row.t,row);
    }
    token=res.next_page_token??undefined;if(!token)break;
   }
   if(token||all.size>25000)throw Error("Alpaca pagination incomplete "+symbol);
  }
  data[symbol]=[...all.values()];
 }
 const d=normalize(data,sessions),payload=JSON.stringify(d);
 if(Buffer.byteLength(payload)>5_000_000)throw Error("Dataset exceeds storage bound");
 await requireJohnResearchQuota();
 await db`insert into research.john_intraday_inputs(protocol,source,dataset_hash,payload,sessions) values(${PROTOCOL},'alpaca:sip:15min:raw+calendar',${d.hash},${payload},107) on conflict do nothing`;
 const [check]=await db<{dataset_hash:string;payload:string}[]>`select dataset_hash,payload from research.john_intraday_inputs where protocol=${PROTOCOL}`;
 if(check?.dataset_hash!==d.hash||check.payload!==payload)throw Error("Dataset archive readback mismatch");
 return d;
}
export async function johnLabState(){
 const db=await researchSql();
 const [settings]=await db<{automatic:boolean;interval_hours:number;last_attempt:string|null}[]>`select automatic,interval_hours,last_attempt::text from research.john_intraday_settings where singleton`;
 const runs=await db<Run[]>`select generation,spec_id,proposal,status,result,error,audit_status,audit,next_proposal,audit_error from research.john_intraday_runs order by generation desc limit 36`;
 return {settings,runs};
}
export async function setJohnCadence(automatic:boolean,hours:number){
 if(![24,48,168].includes(hours))throw Error("Invalid cadence");
 await requireJohnResearchQuota();
 const db=await researchSql();
 await db`update research.john_intraday_settings set automatic=${automatic},interval_hours=${hours},updated_at=now() where singleton`;
}
export async function runJohnIteration(trigger:"manual"|"auto"|"baseline-preview"="manual",expectedGeneration?:number){
 if(trigger==="baseline-preview"&&process.env.VERCEL_ENV!=="preview")return {status:"blocked",reason:"Preview only"};
 await requireJohnResearchQuota();
 const db=await researchSql();
 const claim=await db.begin(async tx=>{
  const [lock]=await tx<{ok:boolean}[]>`select pg_try_advisory_xact_lock(62511019) ok`;if(!lock?.ok)return null;
  const [settings]=await tx<{automatic:boolean;due:boolean}[]>`select automatic,(last_attempt is null or last_attempt<=now()-make_interval(hours=>interval_hours)+interval '5 minutes') due from research.john_intraday_settings where singleton for update`;
  if(!settings||trigger==="auto"&&(!settings.automatic||!settings.due))return null;
  const runs=await tx<Run[]>`select generation,spec_id,proposal,status,result,audit_status,next_proposal from research.john_intraday_runs order by generation desc`;
  if(runs.some(x=>x.status==="running"||x.audit_status==="running"))return null;
  const previous=runs[0];
  if(expectedGeneration!==undefined&&(previous?.status==="failed"?previous.generation:(previous?.generation??0)+1)!==expectedGeneration)return null;
  if(previous?.status==="failed"&&previous.audit_status==="pending"&&trigger!=="auto"&&(trigger!=="baseline-preview"||previous.generation===1)){
   const [retry]=await tx<{generation:number}[]>`update research.john_intraday_runs set attempts=attempts||jsonb_build_array(jsonb_build_object('status',status,'error',error,'started_at',started_at,'finished_at',finished_at)),status='running',error=null,started_at=now(),finished_at=null where generation=${previous.generation} and jsonb_array_length(attempts)<2 returning generation`;
   if(!retry)return null;
   await tx`update research.john_intraday_settings set last_attempt=now() where singleton`;
   return {proposal:previous.proposal,generation:previous.generation};
  }
  if(trigger==="baseline-preview"&&previous)return null;
  if(previous&&(previous.status!=="completed"||previous.audit_status!=="completed"||!previous.next_proposal))return null;
  const proposal=previous?.next_proposal??FIRST,id=specId(proposal.spec),generation=(previous?.generation??0)+1;
  if(generation>36||runs.some(r=>r.spec_id===id)||previous&&!oneChange(previous.proposal.spec,proposal.spec))return null;
  await tx`insert into research.john_intraday_runs(generation,spec_id,proposal,status) values(${generation},${id},${tx.json(proposal as never)},'running')`;
  await tx`update research.john_intraday_settings set last_attempt=now() where singleton`;
  return {proposal,generation};
 });
 if(!claim)return {status:"unchanged",reason:"No pending approved hypothesis, not due, or already running"};
 try{
  const d=await loadDataset(),result=evaluate(d,claim.proposal.spec);
  await db`update research.john_intraday_runs set status='completed',result=${db.json(result as never)},finished_at=now() where generation=${claim.generation} and status='running'`;
  return {status:"completed",generation:claim.generation,result};
 }catch(e){
  await db`update research.john_intraday_runs set status='failed',error=${String(e).slice(0,250)},finished_at=now() where generation=${claim.generation} and status='running'`;
  return {status:"failed",generation:claim.generation,reason:"Data or simulation failed; inspect lab"};
 }
}
export async function johnAuditEvidence(){
 await requireJohnResearchQuota();
 const {runs}=await johnLabState(),r=runs[0];
 if(!r||r.status!=="completed"||!r.result)return null;
 return {run:r,prior:runs.map(x=>({generation:x.generation,spec:x.proposal.spec,status:x.status,result:x.result?.validation??null})),suggestion:nextDeterministic(r.proposal.spec,r.result,runs.map(x=>x.proposal.spec))};
}
