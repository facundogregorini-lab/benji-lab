import "server-only";
import {researchSql} from "@/lib/db/research";
import {requireJohnResearchQuota} from "./john-intraday-lab";
import {PROTOCOL,digest,type Dataset} from "./john-intraday";
import {FIRST,canonical,specId,evaluateFactors,type Proposal,type Result,candidates} from "./factor-discovery";
export type Run={generation:number;proposal:Proposal;status:string;result:Result|null;error:string|null;audit_status:string;audit:{summary:string;actualCostUsd:number;limitations:string[]}|null;next_proposal:Proposal|null;audit_error:string|null};
export async function factorState(){
 const db=await researchSql();
 const [settings]=await db<{automatic:boolean;interval_hours:number;last_attempt:string|null}[]> `select automatic,interval_hours,last_attempt::text from research.factor_discovery_settings where singleton`;
 const runs=await db<Run[]>`select generation,proposal,status,result,error,audit_status,audit,next_proposal,audit_error from research.factor_discovery_runs order by generation desc limit 12`;
 return {settings,runs};
}
export async function factorCadence(automatic:boolean,hours:number){
 if(![24,48,168].includes(hours))throw Error("Invalid cadence");
 await requireJohnResearchQuota();const db=await researchSql();await db`update research.factor_discovery_settings set automatic=${automatic},interval_hours=${hours} where singleton`;
}
export async function factorIteration(trigger:"manual"|"auto",expected?:number){
 await requireJohnResearchQuota();const db=await researchSql();
 const claim=await db.begin(async tx=>{
  const [lock]=await tx<{ok:boolean}[]>`select pg_try_advisory_xact_lock(62511020) ok`;if(!lock?.ok)return null;
  const [settings]=await tx<{automatic:boolean;due:boolean}[]>`select automatic,(last_attempt is null or last_attempt<=now()-make_interval(hours=>interval_hours)+interval '5 minutes') due from research.factor_discovery_settings where singleton for update`;
  if(!settings||trigger==="auto"&&(!settings.automatic||!settings.due))return null;
  const runs=await tx<Run[]>`select generation,proposal,status,audit_status,next_proposal from research.factor_discovery_runs order by generation desc`,last=runs[0],generation=(last?.generation??0)+1;
  if(expected!==undefined&&generation!==expected||generation>12||runs.some(r=>r.status==="running"||r.audit_status==="running")||last&&(last.status!=="completed"||last.audit_status!=="completed"||!last.next_proposal))return null;
  const proposal=last?.next_proposal??FIRST,id=specId(proposal.spec);
  if(runs.some(r=>specId(r.proposal.spec)===id)||last&&!candidates(last.proposal.spec,runs.map(r=>r.proposal.spec)).some(s=>specId(s)===id))return null;
  await tx`insert into research.factor_discovery_runs(generation,spec_id,proposal,status) values(${generation},${id},${tx.json(proposal as never)},'running')`;
  await tx`update research.factor_discovery_settings set last_attempt=now() where singleton`;return {generation,proposal};
 });
 if(!claim)return {status:"unchanged",reason:"No hay hipótesis nueva habilitada o existe una ejecución pendiente."};
 try{
  const [stored]=await db<{dataset_hash:string;payload:string}[]>`select dataset_hash,payload from research.john_intraday_inputs where protocol=${PROTOCOL}`;
  if(!stored)throw Error("Frozen archive unavailable");
  const d=JSON.parse(stored.payload) as Dataset;
  if(d.hash!==stored.dataset_hash||digest({sessions:d.sessions,panel:d.panel})!==d.hash)throw Error("Frozen archive mismatch");
  const result=evaluateFactors(d,canonical(claim.proposal.spec));
  await db`update research.factor_discovery_runs set status='completed',result=${db.json(result as never)},finished_at=now() where generation=${claim.generation} and status='running'`;
  return {status:"completed",generation:claim.generation,result};
 }catch(e){await db`update research.factor_discovery_runs set status='failed',error=${e instanceof Error?e.message.slice(0,160):"Simulation failed"},finished_at=now() where generation=${claim.generation} and status='running'`;return {status:"failed",reason:"Falló la simulación; no se ejecutaron órdenes."};}
}
