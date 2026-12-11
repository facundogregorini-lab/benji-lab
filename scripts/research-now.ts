import {advanceResearch} from "@/lib/experiment/research-cycle";
import {sql} from "@/lib/db";
async function main(){
 if(process.env.VERCEL_ENV!=="production"||!process.argv.includes("--capture-research-now"))throw Error("Explicit production operator invocation required");
 try{console.log("BENJI_RESEARCH_CAPTURE "+JSON.stringify(await advanceResearch()));}
 finally{await sql().end({timeout:5});}
}
main().catch(e=>{console.error("BENJI_RESEARCH_CAPTURE failed",String(e).slice(0,250));process.exitCode=1;});
