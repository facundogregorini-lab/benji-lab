/** Isolated, explicit operator trial. Default mode reads archived evidence only.
 * No broker, trading engine, job scheduler, mutation or live tool is imported or invoked.
 */
import OpenAI from "openai";
import {createHash} from "node:crypto";
import {writeFile,appendFile} from "node:fs/promises";
import {sql} from "@/lib/db";
import {env} from "@/lib/env";
import {archivedRun,frozenRequests,countFrozenPair} from "@/lib/agent/frozen-preflight";
import {compareFrozenArms,type ReplayArm,type ReplayVariant} from "@/lib/agent/frozen-lean-replay";
import {worstCaseCallCost,costUsd,type Usage} from "@/lib/agent/pricing";
const flag=(name:string)=>{const at=process.argv.indexOf(name);return at>=0?process.argv[at+1]:undefined;};
const hash=(x:string)=>createHash("sha256").update(x).digest("hex");
async function main(){
 const id=flag("--run-id"),variant=flag("--variant")??"compact";
 if(!id||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||!["compact","concise","effort"].includes(variant))throw Error("Require --run-id UUID and --variant compact|concise|effort");
 const r=await archivedRun(id);
 const v=variant as ReplayVariant;
 const {packets}=frozenRequests(r,v);
 const effort=String(r.agent_config.reasoning_effort);
 if(!["low","medium","high","xhigh","max"].includes(effort))throw Error("Unknown archived reasoning effort");
 const baseEffort=effort as "low"|"medium"|"high"|"xhigh"|"max";
 const challengerEffort=v==="effort"?(baseEffort==="max"?"xhigh":baseEffort==="xhigh"?"high":baseEffort==="high"?"medium":baseEffort==="medium"?"low":null):baseEffort;
 if(challengerEffort===null)throw Error("No lower effort available");
 const meta={protocol:"frozen-lean-pair-v1",runId:id,date:r.trading_date,model:r.model,variant:v,efforts:[baseEffort,challengerEffort],chars:packets.map(x=>x.length),inputHashes:packets.map(hash),limitation:"Archived inputs only, including recorded tool responses; this is not a full production replay. No trades, no future tools, no alpha inference."};
 console.log(JSON.stringify(meta));
 if(!process.argv.includes("--execute"))return;
 const budget=Number(flag("--max-usd")),preferred=Number(flag("--max-output-tokens")??12000),out=flag("--out");
 if(!(budget>0&&budget<=1)||!out||!Number.isSafeInteger(preferred)||preferred<1000||preferred>64000)throw Error("Paid trial requires explicit --max-usd <= 1, --out (new local file), valid --max-output-tokens");
 const key=env().OPENAI_API_KEY;if(!key)throw Error("OPENAI_API_KEY unavailable");
 const client=new OpenAI({apiKey:key,maxRetries:0,timeout:240000});
 const {counts,cap,reserve,pricing,req}=await countFrozenPair(client,r,v,budget,preferred);
 await writeFile(out,JSON.stringify({...meta,counts,cap,reserve,budget,pricing,phase:"preflight"})+"\n",{flag:"wx",mode:0o600});
 if(!cap){console.log("Pair rejected before generation: insufficient budget.");return;}
 const arms:ReplayArm[]=[];
 for(let i=0;i<2;i++){
  await appendFile(out,JSON.stringify({arm:i,phase:"submission_intent",reserve:worstCaseCallCost(counts[i],cap,pricing)})+"\n");
  const start=Date.now();
  // Never retry an uncertain paid submission.
  const response=await client.responses.create({...req[i],reasoning:{effort:i===0?baseEffort:challengerEffort},max_output_tokens:cap,store:false});
  const u=response.usage;
  const usage:Usage|null=u?{input_tokens:u.input_tokens,cached_tokens:u.input_tokens_details?.cached_tokens??0,cache_write_tokens:u.input_tokens_details?.cache_write_tokens??0,output_tokens:u.output_tokens,reasoning_tokens:u.output_tokens_details?.reasoning_tokens??0}:null;
  let output:unknown=null;try{output=JSON.parse(response.output_text);}catch{/* invalid output is recorded */}
  const arm={status:response.status??"unknown",output,usage,elapsedMs:Date.now()-start,model:response.model??null};
  arms.push(arm);
  await appendFile(out,JSON.stringify({arm:i,phase:"response",responseId:response.id,...arm})+"\n");
  if(!usage||costUsd(usage,pricing)>worstCaseCallCost(counts[i],cap,pricing)+1e-6)throw Error("Usage missing or reserve violated; stop before another generation");
 }
 const report=compareFrozenArms(arms[0],arms[1],pricing);
 await appendFile(out,JSON.stringify({phase:"comparison",report})+"\n");
 console.log(JSON.stringify({comparable:report.comparable,decisionDrift:report.decisionDrift,controlCost:report.control.costUsd,challengerCost:report.challenger.costUsd,limitation:report.limitation}));
}
main().catch(e=>{console.error("Lean replay stopped",e instanceof Error?e.message:"unknown");process.exitCode=1;}).finally(async()=>{try{await sql().end({timeout:5});}catch{/* no connection */}});
