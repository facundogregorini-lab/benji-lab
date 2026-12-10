/** Explicit operator-only research command; not part of normal app build. */
import {runFactorTraining} from "@/lib/experiment/factor-training";
import {sql} from "@/lib/db";
async function main(){
 if(process.env.VERCEL_ENV!=="production"||!process.argv.includes("--run-factor-training-now"))throw Error("Explicit production invocation required");
 try{const result=await runFactorTraining();console.log("BENJI_FACTOR_OUTCOME "+JSON.stringify(result));}
 finally{await sql().end({timeout:5});}
}
main().catch(()=>{console.error("BENJI_FACTOR_OUTCOME unexpected error; consult training logs");process.exitCode=1;});
