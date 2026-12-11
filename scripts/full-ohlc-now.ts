import {runFullOhlcHistory} from "@/lib/experiment/training-universe-history";
import {sql} from "@/lib/db";
async function main(){
 if(process.env.VERCEL_ENV!=="production"||!process.argv.includes("--full-ohlc-now"))throw Error("Explicit operator invocation required");
 const started=Date.now();
 try{
  for(let i=0;i<6&&Date.now()-started<660000;i++){
   const r=await runFullOhlcHistory(96);
   console.log("BENJI_FULL_OHLC "+JSON.stringify(r));
   if(r.status==="skipped"||!r.progress?.some(p=>p.status==="pending"||p.status==="failed"))break;
  }
 }finally{await sql().end({timeout:5});}
}
main().catch(e=>{console.error("BENJI_FULL_OHLC failed",String(e).slice(0,300));process.exitCode=1;});
