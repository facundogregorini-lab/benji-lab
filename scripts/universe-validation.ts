import { fetchSp500Universe, SECTOR_ETFS } from "@/lib/integrations/ssga/universe";
import { getDailyBars, barDate } from "@/lib/integrations/alpaca/data";
import { env, flags } from "@/lib/env";

const result: Record<string, unknown> = { success: false, read_only: true, orders_sent: 0 };
let step = "configuration";
async function main() {
 if(!flags.hardKillSwitch() || env().ALLOW_MOCKS !== "false" || !flags.hasAlpaca()) throw new Error("unsafe_or_missing_configuration");
 step="universe";
 const u=await fetchSp500Universe();
 const syms=[...new Set(u.members.map(m=>m.symbol))];
 const sectors=Object.fromEntries(Object.values(SECTOR_ETFS).map(s=>[s,u.members.filter(m=>m.sector===s).length]));
 Object.assign(result,{as_of:u.asOf,symbols:syms.length,unmatched:u.unmatched,sectors,source_count:u.sourceUrls.length});
 if(syms.length<490||syms.length>510||syms.length!==u.members.length||u.unmatched.length>5||Object.values(sectors).some(n=>n===0))throw new Error("invalid_universe");
 step="prices";
 const cutoff = new Date(Date.now()-86400000).toISOString().slice(0,10);
 const start = new Date(Date.parse(cutoff)-10*86400000).toISOString();
 const bars: Awaited<ReturnType<typeof getDailyBars>>={};
 const rejected: string[]=[];
 const batchErrors: {count:number;status:number}[]=[];
 async function fetchBatch(symbols:string[]) {
   try { Object.assign(bars,await getDailyBars(symbols,start,cutoff+"T23:59:59Z","all")); }
   catch(e) {
     if((e as {status?:number})?.status!==400)throw e;
     batchErrors.push({count:symbols.length,status:400});
     if(symbols.length===1){rejected.push(symbols[0]);return;}
     const half=Math.floor(symbols.length/2);
     await fetchBatch(symbols.slice(0,half));await fetchBatch(symbols.slice(half));
   }
 }
 const all=[...syms,"SPY"];
 for(let i=0;i<all.length;i+=50)await fetchBatch(all.slice(i,i+50));
 result.rejected_symbols=rejected;
 result.batch_errors=batchErrors;
 const covered=syms.filter(s=>(bars[s]??[]).some(b=>barDate(b)===cutoff&&Number.isFinite(b.c)&&b.c>0));
 result.price_coverage={cutoff,covered:covered.length,total:syms.length,missing:syms.filter(s=>!covered.includes(s)),spy_bars:bars.SPY?.length??0,total_bars:Object.values(bars).reduce((n,b)=>n+b.length,0)};
 if(rejected.length||covered.length!==syms.length||!bars.SPY?.length)throw new Error("price_coverage");
 result.success=true;
}
main().catch(e=>{result.step=step;result.http_status=typeof e?.status==="number"?e.status:null;result.reason=typeof e?.message==="string"&&/^(unsafe_or_missing_configuration|invalid_universe|price_coverage)$/.test(e.message)?e.message:"source_or_parser_error";process.exitCode=1;}).finally(()=>console.log("BENJI_UNIVERSE_VALIDATION "+JSON.stringify(result)));
