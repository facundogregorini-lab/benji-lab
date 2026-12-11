import {runReferenceFactors} from "@/lib/experiment/training-reference-factors";
import {sql} from "@/lib/db";
async function main(){
 if(process.env.VERCEL_ENV!=="production"||!process.argv.includes("--reference-factors-now"))throw Error("Explicit operator invocation required");
 try{console.log("BENJI_REFERENCE_FACTORS "+JSON.stringify(await runReferenceFactors()));}
 finally{await sql().end({timeout:5});}
}
main().catch(e=>{console.error("BENJI_REFERENCE_FACTORS failed",String(e).slice(0,300));process.exitCode=1;});
