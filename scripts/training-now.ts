/** Explicit operator command. Never part of the normal app build or cron. */
import {runTraining} from "@/lib/experiment/training";
import {sql} from "@/lib/db";
async function main(){
 if(process.env.VERCEL_ENV!=="production"||!process.argv.includes("--run-training-now"))throw Error("Explicit production operator invocation required");
 try{
  const outcome=await runTraining(new Date(),{trigger:"manual"});
  // Only protocol outcomes, never environment variables or provider credentials.
  console.log("BENJI_TRAINING_OUTCOME "+JSON.stringify(outcome));
 }finally{await sql().end({timeout:5});}
}
main().catch(()=>{console.error("BENJI_TRAINING_OUTCOME unexpected error; consult training logs");process.exitCode=1;});
