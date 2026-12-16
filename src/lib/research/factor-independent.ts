import "server-only";
import {researchSql} from "@/lib/db/research";
import {requireJohnResearchQuota} from "./john-intraday-lab";
import {factorState} from "./factor-discovery-lab";
import {evaluateIndependentFactors,canonical,specId,type Spec,type Result} from "./factor-discovery";
import {SYMBOLS,START,END,PROTOCOL,digest,normalize,partition,type Dataset,type Bar} from "./john-intraday";
import {alpacaData} from "@/lib/integrations/alpaca/client";
import {getCalendar} from "@/lib/integrations/alpaca/trading";
type Gate={generation:number;status:string;frozen_spec:Spec;evidence_hash:string;result:Result|null;error:string|null};
export async function independentState(){
 const db=await researchSql();
 const [gate]=await db<Gate[]>`select generation,status,frozen_spec,evidence_hash,result,error from research.factor_independent_gate where singleton`;
 const {runs}=await factorState(),last=runs[0],r=last?.result;
 // A single economic candidate, multiplicity accounted for conservatively over the 12 allowed trials.
 const eligible=!!(last&&last.status==="completed"&&last.audit_status==="completed"&&!last.next_proposal&&r?.passesExploratoryGate&&r.pExploratory!==null&&r.pExploratory<.05/12&&(r.meanDailyExcess??0)>0);
 return {gate:gate??null,eligible:eligible&&!gate,reason:gate?"Muestra bloqueada para nuevas búsquedas.":eligible?"Candidato económico y estadístico; requiere revisión humana.":"Ningún candidato supera el filtro económico y p < 0,05/12 en validación exploratoria."};
}
export async function executeIndependent(generation:number){
 if(process.env.VERCEL_ENV!=="production")return {status:"blocked",reason:"Production owner only"};
 await requireJohnResearchQuota();const db=await researchSql();
 const claim=await db.begin(async tx=>{
  await tx`select pg_advisory_xact_lock(62511020)`;
  const [last]=await tx<{generation:number;proposal:{spec:Spec};status:string;audit_status:string;next_proposal:unknown;result:Result|null}[]>`select generation,proposal,status,audit_status,next_proposal,result from research.factor_discovery_runs order by generation desc limit 1 for update`;
  const r=last?.result;
  if(!last||last.generation!==generation||last.status!=="completed"||last.audit_status!=="completed"||last.next_proposal||!r?.passesExploratoryGate||r.pExploratory===null||r.pExploratory>=.05/12||(r.meanDailyExcess??0)<=0)return null;
  const spec=canonical(last.proposal.spec),evidence=digest({protocol:"factor-independent-v1",generation,specId:specId(spec),result:r,training:"107 sessions",test:"30 sessions",costs:[10,25]});
  const [row]=await tx`insert into research.factor_independent_gate(singleton,generation,frozen_spec,evidence_hash,status) values(true,${generation},${tx.json(spec as never)},${evidence},'running') on conflict do nothing returning generation`;
  if(!row)return null;
  await tx`update research.factor_discovery_settings set automatic=false where singleton`;
  return {spec,evidence,hash:r.datasetHash};
 });
 if(!claim)return {status:"blocked",reason:"No frozen eligible candidate or holdout already registered."};
 try{
  const [archive]=await db<{dataset_hash:string;payload:string}[]>`select dataset_hash,payload from research.john_intraday_inputs where protocol=${PROTOCOL}`;
  if(!archive||archive.dataset_hash!==claim.hash)throw Error("Training archive mismatch");
  const old=JSON.parse(archive.payload) as Dataset;
  if(old.sessions.length!==107||digest({sessions:old.sessions,panel:old.panel})!==claim.hash)throw Error("Training data mismatch");
  const split=partition(await getCalendar(START,END));
  if(digest([...split.development,...split.validation])!==digest(old.sessions))throw Error("Calendar mismatch");
  const sessions=split.holdout,first=sessions[0].date,last=sessions.at(-1)!.date,data:Record<string,Bar[]>={};
  for(const symbol of SYMBOLS){
   const map=new Map<string,Bar>();let token:string|undefined;
   for(let page=0;page<10;page++){
    const a=await alpacaData<{bars:Bar[]|null;next_page_token:string|null}>(`/v2/stocks/${symbol}/bars`,{timeframe:"15Min",start:first+"T00:00:00Z",end:last+"T23:59:59Z",feed:"sip",adjustment:"raw",limit:10000,sort:"asc",page_token:token});
    for(const b of a.bars??[]){const row={t:new Date(b.t).toISOString(),o:b.o,h:b.h,l:b.l,c:b.c,v:b.v},prior=map.get(row.t);if(prior&&digest(prior)!==digest(row))throw Error("Conflicting bar");map.set(row.t,row);}
    token=a.next_page_token??undefined;if(!token)break;
   }
   if(token||map.size>15000)throw Error("Incomplete holdout");data[symbol]=[...map.values()];
  }
  const hold=normalize(data,sessions),panel=Object.fromEntries(SYMBOLS.map(s=>[s,[...old.panel[s],...hold.panel[s]]])),all=[...old.sessions,...hold.sessions];
  const d={sessions:all,panel,hash:digest({sessions:all,panel})},result=evaluateIndependentFactors(d,claim.spec);
  await db`update research.factor_independent_gate set status='completed',result=${db.json({...result,holdoutHash:hold.hash,trainingHash:claim.hash,prospectiveRequired:true,promotionAllowed:false} as never)} where singleton and status='running' and evidence_hash=${claim.evidence}`;
  return {status:"completed",result};
 }catch(e){await db`update research.factor_independent_gate set status='failed',error=${e instanceof Error?e.message.slice(0,140):"Holdout failed"} where singleton and status='running' and evidence_hash=${claim.evidence}`;return {status:"failed",reason:"Muestra no reutilizable: requiere revisión del protocolo."};}
}
