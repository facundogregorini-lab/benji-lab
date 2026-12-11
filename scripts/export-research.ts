/**
 * Read-only, bounded local research export. Never run in Vercel or CI.
 * Default: metadata plan only. Explicit --export, --dataset and --max-mb required.
 * No data is deleted, no services provisioned, no secret printed.
 */
import postgres from "postgres";
import {createHash} from "node:crypto";
import {gzipSync,gunzipSync} from "node:zlib";
import {mkdirSync,existsSync,readFileSync,writeFileSync,renameSync} from "node:fs";
import {join,resolve} from "node:path";
import {homedir} from "node:os";
const args=process.argv.slice(2);
const arg=(name:string)=>{const i=args.indexOf(name);return i<0?undefined:args[i+1];};
const dataset=arg("--dataset");
const exporting=args.includes("--export");
const maxMb=Number(arg("--max-mb"));
const root=resolve(arg("--out")??join(homedir(),"benji-research"));
const digest=(s:string)=>createHash("sha256").update(s,"utf8").digest("hex");
function atomic(path:string,body:string|Buffer){const temp=path+".tmp";writeFileSync(temp,body,{mode:0o600});renameSync(temp,path);}
type Meta={dataset:string;chunk_key:string;source:string;observations:number;bytes:number;checksum:string};
async function main(){
 if(process.env.VERCEL||process.env.CI)throw Error("Local export only");
 if(exporting&&(!dataset||!args.includes("--confirm-transfer")||!Number.isFinite(maxMb)||maxMb<=0||maxMb>1000))throw Error("Export requires --dataset, --max-mb (0–1000), and --confirm-transfer");
 const url=process.env.BENJI_RESEARCH_DATABASE_URL;
 if(!url)throw Error("Configure BENJI_RESEARCH_DATABASE_URL locally with a read-only database role");
 const db=postgres(url,{prepare:false,max:1,connect_timeout:10,idle_timeout:5});
 try{
  const summary=await db.begin("read only",tx=>tx`select dataset,count(*)::int chunks,sum(observations)::bigint observations,sum(octet_length(payload::text))::bigint bytes from training_history_chunks where (${dataset??null}::text is null or dataset=${dataset??null}) group by dataset order by dataset`);
  console.table(summary);
  if(!exporting){console.log("Plan only; no payload downloaded. Wait for available quota before exporting.");return;}
  mkdirSync(root,{recursive:true,mode:0o700});
  const meta=await db.begin("read only",tx=>tx<Meta[]>`select dataset,chunk_key,source,observations,octet_length(payload::text) bytes,md5(payload::text) checksum from training_history_chunks where dataset=${dataset!} order by chunk_key`);
  if(!meta.length)throw Error("Dataset not found");
  let transferred=0,complete=0;
  const cap=Math.floor(maxMb*1_000_000);
  for(const m of meta){
   const stem=digest(m.dataset+"\0"+m.chunk_key),file=join(root,stem+".json.gz"),sidecar=join(root,stem+".meta.json");
   if(existsSync(file)&&existsSync(sidecar)){
    try{const old=JSON.parse(readFileSync(sidecar,"utf8"));const raw=gunzipSync(readFileSync(file)).toString("utf8");
     if(old.dataset===m.dataset&&old.chunk_key===m.chunk_key&&old.checksum===m.checksum&&old.sha256===digest(raw)&&Buffer.byteLength(raw)===Number(m.bytes)){complete++;continue;}
    }catch{/* replace invalid local copy only after new hash verification */}
   }
   // Conservative allowance for response framing; actual network quota is provider-metered.
   const estimate=Math.ceil(Number(m.bytes)*1.10)+4096;
   if(transferred+estimate>cap){console.log("Stopped at configured transfer budget.");break;}
   transferred+=estimate;
   const [row]=await db.begin("read only",tx=>tx<{raw:string}[]>`select payload::text raw from training_history_chunks where dataset=${m.dataset} and chunk_key=${m.chunk_key} and md5(payload::text)=${m.checksum} and octet_length(payload::text)=${m.bytes}`);
   if(!row||Buffer.byteLength(row.raw)!==Number(m.bytes)||createHash("md5").update(row.raw,"utf8").digest("hex")!==m.checksum)throw Error("Source changed; retry plan before export");
   atomic(file,gzipSync(row.raw,{level:6}));atomic(sidecar,JSON.stringify({...m,sha256:digest(row.raw),file:stem+".json.gz"}));
   complete++;
  }
  console.log(JSON.stringify({dataset,complete,total:meta.length,estimatedPayloadAndFramingBytes:transferred,capBytes:cap,completeDataset:complete===meta.length}));
 }finally{await db.end();}
}
main().catch(e=>{console.error("Export stopped:",e instanceof Error&&["Local export only","Dataset not found","Source changed; retry plan before export","Configure BENJI_RESEARCH_DATABASE_URL locally with a read-only database role","Export requires --dataset, --max-mb (0–1000), and --confirm-transfer"].includes(e.message)?e.message:"Database or local file operation failed. No source data changed.");process.exitCode=1;});
