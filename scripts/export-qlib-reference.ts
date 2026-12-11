/** Export audited archive to a local, Qlib-compatible minimal CSV provider input.
 * Operator only. Uses existing DB configuration; never exports credentials.
 * No Python dependencies are installed and no high/low or adjustment factors are imputed.
 */
import {mkdir,appendFile,writeFile} from "node:fs/promises";
import {resolve,join} from "node:path";
import {sql} from "@/lib/db";
import membership from "../src/lib/experiment/training-data/sp500-2015-2026.json";
import type {FactorBar} from "../src/lib/experiment/factor-backtest";
const header="symbol,date,open,close,volume\n";
async function main(){
 const arg=process.argv[2];if(!arg||!process.argv.includes("--export-qlib-reference"))throw Error("Specify a new local directory and explicit flag");
 const root=resolve(arg);await mkdir(root,{recursive:false});await mkdir(join(root,"prices"));
 const seen=new Set<string>(),symbols=new Set<string>();
 for(let year=2016;year<=2026;year++){
  const rows=await sql()<{bars:FactorBar[]}[]>`select payload->'adjusted' bars from training_history_chunks where dataset='sp500_daily_10y_v2' and chunk_key like ${year+":%"} order by chunk_key`;
  if(rows.length!==32)throw Error("Missing archive year "+year);
  for(const {bars} of rows){
   const grouped=new Map<string,FactorBar[]>();
   for(const b of bars){if(!/^[A-Z0-9.]+$/.test(b.symbol)||!/^\d{4}-\d{2}-\d{2}$/.test(b.date)||b.open<=0||b.close<=0||!Number.isFinite(b.open)||!Number.isFinite(b.close))throw Error("Invalid archived bar");const a=grouped.get(b.symbol)??[];a.push(b);grouped.set(b.symbol,a);}
   for(const [symbol,bars] of grouped){symbols.add(symbol);const file=join(root,"prices",symbol+".csv"),sorted=bars.sort((a,b)=>a.date.localeCompare(b.date));const content=sorted.map(b=>[b.symbol,b.date,b.open,b.close,b.volume??""].join(",")).join("\n")+"\n";await appendFile(file,(seen.has(symbol)?"":header)+content);seen.add(symbol);}
  }
 }
 await writeFile(join(root,"membership.json"),JSON.stringify(membership));
 await writeFile(join(root,"manifest.json"),JSON.stringify({source:"Benji training_history_chunks/sp500_daily_10y_v2",start:"2016-01-01",end:"2026-12-08",symbols:symbols.size,fields:["open","close","volume"],priceAdjustment:"Alpaca all",membership:"Community reconstruction; filter instruments by date, never current membership",limitations:["No full OHLC, corporate action factor or Alpha158 compatibility claim","Use Qlib dump_bin with include_fields open,close,volume; membership intervals must be applied separately; no execution or validation of Qlib in this script","No secrets or production decision data exported"]},null,2));
 console.log("Minimal Qlib CSV archive exported: "+symbols.size+" symbols");
}
main().catch(e=>{console.error(String(e).slice(0,300));process.exitCode=1;}).finally(async()=>{await sql().end({timeout:5});});
