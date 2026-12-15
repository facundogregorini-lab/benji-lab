// Offline CLI. No API, DB, broker or model credentials are read.
import {readFileSync} from "node:fs";
import {executeResearchCycle,registerShadow,observeShadow} from "../src/lib/research/research-journal";
import type {Dataset,Plan,Hypothesis} from "../src/lib/research/research-protocol";
const [command,root,...args]=process.argv.slice(2);
function json<T>(file:string|undefined):T{if(!file)throw Error("Missing input path");return JSON.parse(readFileSync(file,"utf8")) as T;}
if(!root)throw Error("Usage: benji-research.ts cycle|freeze|observe JOURNAL_DIR ...");
if(command==="cycle"){
 const [data,plan,proposals]=args;
 const result=executeResearchCycle(root,json<Dataset>(data),json<Plan>(plan),proposals?json<Hypothesis[]>(proposals):undefined);
 console.log(JSON.stringify(result.status==="completed"?{status:result.status,attempted:result.attempted,id:result.report.id,candidates:result.report.candidates,path:result.path,aiCostUsd:0}:result));
}else if(command==="freeze"){
 const [reportId,hypothesisId,sessions]=args;console.log(JSON.stringify(registerShadow(root,reportId,hypothesisId,json<string[]>(sessions))));
}else if(command==="observe"){
 const [id,data]=args;console.log(JSON.stringify(observeShadow(root,id,json<Dataset>(data))));
}else throw Error("Unknown command");
