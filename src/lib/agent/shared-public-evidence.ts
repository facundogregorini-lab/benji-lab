import {createHash} from "node:crypto";
import type {FrozenTool} from "./frozen-lean-replay";
/** Only public, dated SEC fundamentals and adjusted historical prices. Never news, portfolio, private history, or external signals. */
export type PublicEvidenceRun={participantId:string;session:string;priceCutoff:string;filingCutoff:string;sourceIdentity:string;calls:readonly FrozenTool[]};
function eligible(c:FrozenTool,run:PublicEvidenceRun):boolean{
 if(!["get_company_fundamentals","get_price_history"].includes(c.name))return false;
 try{
  const args=JSON.parse(c.arguments),out=JSON.parse(c.output);
  if(!args||typeof args.symbol!=="string"||!out||typeof out!=="object"||Array.isArray(out)||out.error||out.available===false||out.symbol!==args.symbol.toUpperCase().trim())return false;
  if(c.name==="get_company_fundamentals")return typeof out.source==="string"&&out.source.startsWith("sec:companyfacts:")&&typeof out.latest_filed==="string"&&out.latest_filed<=run.filingCutoff;
  return typeof out.source==="string"&&out.source.startsWith("prices:")&&typeof out.to==="string"&&out.to<=run.priceCutoff;
 }catch{return false;}
}
export function sharedPublicEvidence(a:PublicEvidenceRun,b:PublicEvidenceRun){
 if(a.participantId===b.participantId||a.session!==b.session||a.priceCutoff!==b.priceCutoff||a.filingCutoff!==b.filingCutoff||!a.sourceIdentity||a.sourceIdentity!==b.sourceIdentity)return [];
 const key=(c:FrozenTool)=>createHash("sha256").update(JSON.stringify([a.session,a.priceCutoff,a.filingCutoff,a.sourceIdentity,c.name,c.arguments,c.output])).digest("hex");
 const other=new Set(b.calls.filter(c=>eligible(c,b)).map(key));
 const seen=new Set<string>();
 return a.calls.filter(c=>eligible(c,a)).flatMap(c=>{const id=key(c);if(seen.has(id)||!other.has(id))return [];seen.add(id);return [{id,name:c.name,arguments:c.arguments,output:c.output,chars:c.output.length}];});
}
