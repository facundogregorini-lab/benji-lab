import {mkdirSync,readFileSync,readdirSync,writeFileSync} from "node:fs";
import {resolve,join} from "node:path";
import {digest,type Dataset,type Plan,type Hypothesis,runResearch,freezeCandidate,evaluateFrozen,type Frozen} from "./research-protocol";
type Report=ReturnType<typeof runResearch>;
const validId=(id:string)=>/^[a-f0-9]{64}$/.test(id);
function put(root:string,kind:string,id:string,value:unknown){
 if(!validId(id))throw Error("Invalid record identity");
 const dir=join(resolve(root),kind);mkdirSync(dir,{recursive:true,mode:0o700});
 const path=join(dir,id+".json"),body=JSON.stringify(value,null,2)+"\n";
 try{writeFileSync(path,body,{flag:"wx",mode:0o600});}
 catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST"||readFileSync(path,"utf8")!==body)throw e;}
 return path;
}
export function loadReports(root:string):Report[]{
 const dir=join(resolve(root),"runs");mkdirSync(dir,{recursive:true,mode:0o700});
 return readdirSync(dir).filter(n=>/^[a-f0-9]{64}\.json$/.test(n)).sort().map(n=>{
  const r=JSON.parse(readFileSync(join(dir,n),"utf8")) as {report:Report;checksum:string};
  if(r.checksum!==digest(r.report)||n!==r.report.id+".json")throw Error("Corrupt journal");
  return r.report;
 });
}
export function executeResearchCycle(root:string,d:Dataset,p:Plan,proposals?:readonly Hypothesis[]){
 // Reuse hypotheses only within the exact symbol, data, and protocol window.
 const prior=loadReports(root).filter(r=>r.symbol===d.symbol&&r.dataHash===d.sha256&&digest(r.plan)===digest(p));
 const seen=prior.flatMap(r=>r.results.map(x=>x.id));
 const report=runResearch(d,p,seen,proposals);
 if(report.results.length===0)return {status:"exhausted" as const,attempted:0,aiCostUsd:0};
 const path=put(root,"runs",report.id,{report,checksum:digest(report)});
 return {status:"completed" as const,attempted:report.results.length,path,report};
}
export function registerShadow(root:string,reportId:string,hypothesisId:string,sessions:string[]){
 const report=loadReports(root).find(r=>r.id===reportId);
 if(!report||!report.candidates.includes(hypothesisId))throw Error("Not an eligible exploratory candidate");
 const h=report.results.find(r=>r.id===hypothesisId);
 if(!h||h.status!=="completed")throw Error("Missing candidate");
 const f=freezeCandidate(report.symbol,h.h.strategy,report.plan.stressBps,sessions);
 return {path:put(root,"frozen",f.id,f),candidate:f};
}
export function observeShadow(root:string,id:string,d:Dataset){
 if(!validId(id))throw Error("Invalid candidate id");
 const f=JSON.parse(readFileSync(join(resolve(root),"frozen",id+".json"),"utf8")) as Frozen;
 if(f.id!==id)throw Error("Candidate identity mismatch");
 const result=evaluateFrozen(d,f);
 if(result.status==="review_only")put(root,"reviews",id,{result,dataHash:d.sha256,candidateId:id});
 return result;
}
