import {runLongHistory} from "@/lib/experiment/training-history";
import {sql} from "@/lib/db";
import {runJohnVariantStudy} from "@/lib/experiment/john-variant-training";
import {runUniverseHistory} from "@/lib/experiment/training-universe-history";
async function main(){
 if(process.env.VERCEL_ENV!=="production"||!process.argv.includes("--history-now"))throw Error("Explicit operator invocation required");
 try{console.log("BENJI_JOHN_VARIANTS "+JSON.stringify(await runJohnVariantStudy()));console.log("BENJI_HISTORY_OUTCOME "+JSON.stringify(await runLongHistory(24)));console.log("BENJI_UNIVERSE_OUTCOME "+JSON.stringify(await runUniverseHistory(12,20)));}
 finally{await sql().end({timeout:5});}
}
main().catch(()=>{console.error("BENJI_HISTORY_OUTCOME unexpected error");process.exitCode=1;});
