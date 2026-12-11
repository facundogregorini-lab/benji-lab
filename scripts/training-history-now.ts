import {runLongHistory} from "@/lib/experiment/training-history";
import {sql} from "@/lib/db";
import {runUniverseHistory} from "@/lib/experiment/training-universe-history";
import {runIdentityHistory} from "@/lib/experiment/training-identity-history";
import {runDecadeReplay} from "@/lib/experiment/training-decade-replay";
import {runRevenueRepair} from "@/lib/experiment/training-revenue-repair";
async function main(){
 if(process.env.VERCEL_ENV!=="production"||!process.argv.includes("--history-now"))throw Error("Explicit operator invocation required");
 try{
 const started=Date.now();
 console.log("BENJI_HISTORY_OUTCOME "+JSON.stringify(await runLongHistory(24)));
 // Explicit bounded operator import. Resume from checkpoints rather than rebuilding prior data.
 for(let i=0;i<7&&Date.now()-started<720000;i++){
  console.log("BENJI_IDENTITY_OUTCOME "+JSON.stringify(await runIdentityHistory(8)));
  console.log("BENJI_UNIVERSE_OUTCOME "+JSON.stringify(await runUniverseHistory(96,160)));
 }
 for(let i=0;i<5&&Date.now()-started<720000;i++){
  const repair=await runRevenueRepair(160);
  console.log("BENJI_REVENUE_REPAIR "+JSON.stringify(repair));
  if(repair.status==="skipped"||!repair.progress?.some(x=>x.status==="pending"||x.status==="failed"))break;
 }
 console.log("BENJI_DECADE_OUTCOME "+JSON.stringify(await runDecadeReplay()));
}
 finally{await sql().end({timeout:5});}
}
main().catch(()=>{console.error("BENJI_HISTORY_OUTCOME unexpected error");process.exitCode=1;});
