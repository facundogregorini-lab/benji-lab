// Manual bounded lab cycle. Use --conditions=react-server for optional model provider.
import postgres from "postgres";
import {readFileSync} from "node:fs";
import {assertResearchEndpoint} from "../src/lib/db/research-policy";
import {runLabCycle} from "../src/lib/research/lab-cycle";
import type {Dataset,Plan} from "../src/lib/research/research-protocol";
const [datasetPath,planPath,resumeFamily]=process.argv.slice(2);
async function main(){
 if(!datasetPath||!planPath)throw Error("Missing dataset or plan path");
 const url=process.env.RESEARCH_DATABASE_URL;
 assertResearchEndpoint(process.env.DATABASE_URL,url);
 if(!url)throw Error("Missing research endpoint");
 const db=postgres(url,{max:1,prepare:false,connect_timeout:10,idle_timeout:5});
 try{
  const d=JSON.parse(readFileSync(datasetPath,"utf8")) as Dataset,p=JSON.parse(readFileSync(planPath,"utf8")) as Plan;
  const result=await runLabCycle(db,d,p,{maxJobs:40,maxRounds:3,resumeFamily,deadline:Date.now()+540000,modelPlanner:process.env.BENJI_RESEARCH_MODEL_ENABLED==="true"?async familyId=>{
   const {runBenjiModelPlan}=await import("../src/lib/research/model-provider");
   const r=await runBenjiModelPlan(familyId);return r.status==="completed"&&r.proposals?r.proposals:[];
  }:undefined});
  console.log(JSON.stringify(result));
 }finally{await db.end();}
}
main().catch(e=>{console.error(String(e));process.exitCode=1;});
