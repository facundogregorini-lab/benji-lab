import {runLongHistory} from "@/lib/experiment/training-history";
import {sql} from "@/lib/db";
import {runUniverseHistory} from "@/lib/experiment/training-universe-history";
import {runIdentityHistory} from "@/lib/experiment/training-identity-history";
async function main(){
 if(process.env.VERCEL_ENV!=="production"||!process.argv.includes("--history-now"))throw Error("Explicit operator invocation required");
 try{console.log("BENJI_HISTORY_OUTCOME "+JSON.stringify(await runLongHistory(24)));console.log("BENJI_IDENTITY_OUTCOME "+JSON.stringify(await runIdentityHistory(3)));console.log("BENJI_UNIVERSE_OUTCOME "+JSON.stringify(await runUniverseHistory(24,40)));}
 finally{await sql().end({timeout:5});}
}
main().catch(()=>{console.error("BENJI_HISTORY_OUTCOME unexpected error");process.exitCode=1;});
