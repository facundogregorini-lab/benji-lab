/** One-shot paid review: explicit operator opt-in, fixed $1 lifetime cap for cycle 1. */
import {runTrainingAiReview} from "@/lib/experiment/training-ai";
import {sql} from "@/lib/db";
async function main(){
 if(process.env.VERCEL_ENV!=="production"||!process.argv.includes("--review-cycle-1"))throw Error("Explicit production invocation required");
 try{console.log("BENJI_AI_REVIEW_OUTCOME "+JSON.stringify(await runTrainingAiReview()));}
 finally{await sql().end({timeout:5});}
}
main().catch(()=>{console.error("BENJI_AI_REVIEW_OUTCOME unexpected error; inspect audit table");process.exitCode=1;});
