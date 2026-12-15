// Explicit manual worker; no cron, broker credentials or production database queries.
import postgres from "postgres";
import {readFileSync} from "node:fs";
import {assertResearchEndpoint} from "../src/lib/db/research-policy";
import {enqueueFamily,processNext,summarizeFamily,registerDurableShadow,reviewDurableShadow} from "../src/lib/research/durable-queue";
import {validateDataset,type Dataset,type Plan,type Hypothesis} from "../src/lib/research/research-protocol";
const [cmd,...args]=process.argv.slice(2);
function json<T>(p:string|undefined):T{if(!p)throw Error("Missing path");return JSON.parse(readFileSync(p,"utf8")) as T;}
async function main(){
 const url=process.env.RESEARCH_DATABASE_URL;
 assertResearchEndpoint(process.env.DATABASE_URL,url);
 if(!url)throw Error("Missing research endpoint");
 const sql=postgres(url,{max:1,prepare:false,connect_timeout:10,idle_timeout:5});
 try{
  if(cmd==="enqueue"){const [data,plan,proposals]=args;console.log(JSON.stringify(await enqueueFamily(sql,json<Dataset>(data),json<Plan>(plan),proposals?json<Hypothesis[]>(proposals):undefined)));}
  else if(cmd==="work"){const data=json<Dataset>(args[0]);validateDataset(data);const limit=Number(args[1]??1);if(!Number.isInteger(limit)||limit<1||limit>10)throw Error("Worker limit 1–10");for(let i=0;i<limit;i++){const result=await processNext(sql,data);console.log(JSON.stringify(result));if(result.status==="empty")break;}}
  else if(cmd==="summary"){if(!args[0])throw Error("Missing family");console.log(JSON.stringify(await summarizeFamily(sql,args[0])));}
  else if(cmd==="freeze"){if(!args[0]||!args[1])throw Error("Missing family or hypothesis");console.log(JSON.stringify(await registerDurableShadow(sql,args[0],args[1],json<string[]>(args[2]))));}
  else if(cmd==="observe"){if(!args[0])throw Error("Missing candidate");console.log(JSON.stringify(await reviewDurableShadow(sql,args[0],json<Dataset>(args[1]))));}
  else throw Error("Unknown command");
 }finally{await sql.end();}
}
main().catch(e=>{console.error(String(e));process.exitCode=1;});
