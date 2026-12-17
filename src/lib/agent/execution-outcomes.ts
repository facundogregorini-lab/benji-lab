/** Distinguish terminal historical results from transient work without replaying paid requests. */
export function summarizeAgentOutcomes(results:Record<string,unknown>){
 const values=Object.values(results).filter((v):v is Record<string,unknown>=>!!v&&typeof v==="object");
 return {
  pending:values.some(v=>v.pending===true),
  terminal:values.some(v=>v.terminal===true),
  failed:values.some(v=>v.terminal!==true&&("error" in v||v.ok===false)),
 };
}
export type ReviewAccountingState="pending"|"reserved"|"confirmed"|"unverified"|"not_submitted";
export type ReviewAccounting={state:ReviewAccountingState;diagnostic?:string};
export function technicalReviewFailed(value:unknown):boolean{
 if(!value||typeof value!=="object")return false;
 const v=value as Record<string,unknown>;
 return "error" in v||v.status==="failed"||v.status==="rejected"||
   technicalReviewFailed(v.review)||technicalReviewFailed(v.analysis)||technicalReviewFailed(v.bootstrap);
}
export function technicalCycleFailed(value:unknown):boolean{
 if(!value||typeof value!=="object")return false;
 const v=value as Record<string,unknown>;
 const results=v.results&&typeof v.results==="object"?Object.values(v.results):[];
 return technicalReviewFailed(v.paper)||technicalReviewFailed(v.next)||results.some(technicalReviewFailed);
}
export function technicalCostLabel(state:ReviewAccountingState|undefined,status:string):string{
 if(state==="confirmed")return "Costo IA confirmado";
 if(state==="reserved"||status==="reserved")return "Costo reservado";
 if(state==="unverified"||(!state&&["failed","rejected"].includes(status)))return "Costo sin conciliar";
 if(state==="not_submitted"||state==="pending")return "Costo de intento (sin generación confirmada)";
 return "Costo IA";
}
export function technicalRetrySafe(status:string,accounting:ReviewAccounting|undefined,hasWire:boolean,attemptCost:number):boolean{
 if(!["failed","rejected"].includes(status))return false;
 if(accounting?.state==="confirmed")return true;
 if(accounting?.state==="not_submitted")return !hasWire&&attemptCost===0;
 // Older runs do not distinguish a reservation from an actual debit.
 return !hasWire&&attemptCost===0&&(!accounting||accounting.state==="pending");
}
