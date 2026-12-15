import type postgres from "postgres";
import {assertLabTarget} from "./durable-queue";
import {validatePairedContract,evaluatePairedPaper,type PairedContract,type PaperEvidence} from "./paired-paper";
import type {Frozen} from "./research-protocol";
type Sql=ReturnType<typeof postgres>;
export async function registerPairedPaper(db:Sql,shadowId:string,c:PairedContract){
 await assertLabTarget(db);
 const validated=validatePairedContract(c);
 if(c.candidateId!==shadowId)throw Error("Wrong frozen candidate");
 const [s]=await db<{spec:Frozen;registered_at:string}[]>`select spec,registered_at::text from research.lab_shadow where id=${shadowId} and review is null`;
 if(!s||s.spec.expectedSessions.length!==252||s.spec.expectedSessions.some((d,i)=>d!==c.expectedSessions[i])||new Date(s.registered_at).toISOString().slice(0,10)>=c.anchor)throw Error("No qualifying future candidate with exact calendar");
 const [r]=await db<{id:string}[]>`insert into research.lab_paired_shadow(id,shadow_id,contract) select ${validated.id},${shadowId},${db.json(c as never)} where now() at time zone 'UTC' < ${c.anchor}::date on conflict do nothing returning id`;
 if(!r)throw Error("Pair registration not accepted");
 return {id:r.id,promotionAllowed:false};
}
export async function reviewPairedPaper(db:Sql,id:string,champion:PaperEvidence,challenger:PaperEvidence){
 await assertLabTarget(db);
 const [row]=await db<{contract:PairedContract;review:unknown;registered_at:string}[]>`select contract,review,registered_at::text from research.lab_paired_shadow where id=${id}`;
 if(!row)throw Error("Missing preregistered pair");
 if(row.review)return {status:"already_reviewed",review:row.review,promotionAllowed:false};
 if(new Date(row.registered_at).toISOString().slice(0,10)>=row.contract.anchor||new Date().toISOString().slice(0,10)<=row.contract.expectedSessions.at(-1)!)throw Error("Prospective period not complete");
 const r=evaluatePairedPaper(row.contract,champion,challenger);
 if(r.status!=="blocked")await db`update research.lab_paired_shadow set review=${db.json(r as never)},reviewed_at=now() where id=${id} and review is null`;
 return r;
}
