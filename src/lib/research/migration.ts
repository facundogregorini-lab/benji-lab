import "server-only";
import {sql} from "@/lib/db";
import {researchSql} from "@/lib/db/research";
import {PRODUCTION_PROJECT_ID,RESEARCH_PROJECT_ID} from "@/lib/db/research-policy";
import {neonInfrastructure} from "@/lib/infra/neon-usage";
import {env} from "@/lib/env";
import {batchAllowance,selectChunkBatch,verifyChunk,MAX_BATCH_CHUNKS,type ChunkMeta} from "./migration-policy";

type Dataset={dataset:string;expected_chunks:number;expected_observations:string};
type Plan={id:string;dataset:string;chosen:ChunkMeta[];bytes:number};
/** One bounded batch per UTC day across all datasets. Never mutates the source database.
 * Durable admission is committed before reading payloads; crashes cannot trigger same-day retries.
 * A dataset is verified only after source and destination manifests match, not merely row counts.
 */
export async function migrateResearchBatch(deadline=Date.now()+90_000){
 if(process.env.VERCEL_ENV!=="production"||env().BENJI_RESEARCH_MIGRATION_ENABLED!=="true")return {status:"blocked",reason:"Migration disabled"};
 const [source,dest]=await Promise.all([neonInfrastructure(PRODUCTION_PROJECT_ID,true),neonInfrastructure(RESEARCH_PROJECT_ID,true)]);
 if(!source.allowHistorical||!dest.allowHistorical||!source.usage||!dest.usage)return {status:"blocked",reason:"Unverified or insufficient Neon quota",source:source.level,destination:dest.level};
 const allowance=batchAllowance(source.usage,dest.usage);
 if(allowance<8192)return {status:"blocked",reason:"No transfer headroom"};
 const db=await researchSql();
 const plan=await db.begin(async (tx):Promise<Plan|{status:string;reason:string;dataset?:string}>=>{
  await tx`set local statement_timeout='30s'`;
  const [lock]=await tx<{locked:boolean}[]>`select pg_try_advisory_xact_lock(1638107241) locked`;
  if(!lock?.locked)return {status:"blocked",reason:"Migration busy"} as const;
  // Never auto-repeat a batch that might have transferred data before a timeout.
  const [prior]=await tx`select 1 from research.migration_batches where started_at >= date_trunc('day',now() at time zone 'UTC') at time zone 'UTC' limit 1`;
  if(prior)return {status:"blocked",reason:"Daily migration allowance already used"} as const;
  const [unfinished]=await tx`select 1 from research.migration_batches where status='running' limit 1`;
  if(unfinished)return {status:"blocked",reason:"Previous batch needs reconciliation"} as const;
  const [dataset]=await tx<Dataset[]>`select dataset,expected_chunks,expected_observations::text from research.dataset_inventory where status in ('planned','copying') order by dataset limit 1`;
  if(!dataset)return {status:"idle",reason:"No eligible datasets"} as const;
  const [cursor]=await tx<{last:string|null}[]>`select max(chunk_key collate "C") last from research.chunk_verifications where dataset=${dataset.dataset}`;
  const metadata=await sql().begin("read only",async src=>{
   await src`set local statement_timeout='20s'`;
   return src<ChunkMeta[]>`select chunk_key,source,observations,octet_length(payload::text) bytes,md5(payload::text) checksum,fetched_at::text from public.training_history_chunks where dataset=${dataset.dataset} and (${cursor?.last??null}::text is null or chunk_key collate "C" > ${cursor?.last??null}::text collate "C") order by chunk_key collate "C" limit ${MAX_BATCH_CHUNKS}`;
  });
  if(!metadata.length){
   // Compare one compact digest of the full canonical manifest, not all historical payloads.
   const [a]=await sql().begin("read only",async src=>{await src`set local statement_timeout='30s'`;return src<{n:number;obs:string;digest:string}[]>`select count(*)::int n,coalesce(sum(observations),0)::text obs,encode(sha256(convert_to(coalesce(string_agg(jsonb_build_array(chunk_key,source,observations,md5(payload::text),fetched_at at time zone 'UTC')::text,E'\\n' order by chunk_key collate "C"),''),'UTF8')),'hex') digest from public.training_history_chunks where dataset=${dataset.dataset}`;});
   const [b]=await tx<{n:number;obs:string;digest:string;invalid:number}[]>`select count(*)::int n,coalesce(sum(c.observations),0)::text obs,encode(sha256(convert_to(coalesce(string_agg(jsonb_build_array(c.chunk_key,c.source,c.observations,md5(c.payload::text),c.fetched_at at time zone 'UTC')::text,E'\\n' order by c.chunk_key collate "C"),''),'UTF8')),'hex') digest,count(*) filter(where v.chunk_key is null or v.source_md5<>md5(c.payload::text) or v.payload_sha256<>encode(sha256(convert_to(c.payload::text,'UTF8')),'hex'))::int invalid from research.training_history_chunks c left join research.chunk_verifications v using(dataset,chunk_key) where c.dataset=${dataset.dataset}`;
   const ok=!!a&&!!b&&a.n===dataset.expected_chunks&&a.obs===dataset.expected_observations&&a.n===b.n&&a.obs===b.obs&&a.digest===b.digest&&b.invalid===0;
   await tx`update research.dataset_inventory set status=${ok?"verified":"blocked"} where dataset=${dataset.dataset}`;
   return {status:ok?"verified":"blocked",dataset:dataset.dataset,reason:ok?"Manifest match":"Source or target manifest mismatch"} as const;
  }
  const {chosen,bytes}=selectChunkBatch(metadata,allowance);
  if(!chosen.length)return {status:"blocked",reason:"Next chunk exceeds transfer allowance"} as const;
  const [batch]=await tx<{id:string}[]>`insert into research.migration_batches(dataset,status,estimated_transfer_bytes) values(${dataset.dataset},'running',${bytes}) returning id`;
  await tx`update research.dataset_inventory set status='copying' where dataset=${dataset.dataset}`;
  return {id:batch.id,dataset:dataset.dataset,chosen,bytes} satisfies Plan;
 });
 if(!("id" in plan))return plan;
 try{
  // One source chunk at a time. Read-only transaction checks immutable metadata.
  let copied=0;
  for(const m of plan.chosen){
   if(Date.now()+35_000>=deadline)break;
   const [row]=await sql().begin("read only",async src=>{await src`set local statement_timeout='20s'`;return src<{raw:string}[]>`select payload::text raw from public.training_history_chunks where dataset=${plan.dataset} and chunk_key=${m.chunk_key} and source=${m.source} and observations=${m.observations} and fetched_at=${m.fetched_at}::timestamptz and md5(payload::text)=${m.checksum} and octet_length(payload::text)=${Number(m.bytes)}`;});
   if(!row)throw Error("Source changed");
   const hash=verifyChunk(row.raw,m);
   await db.begin(async tx=>{
    await tx`set local statement_timeout='20s'`;
    await tx`insert into research.training_history_chunks(dataset,chunk_key,source,payload,observations,fetched_at) values(${plan.dataset},${m.chunk_key},${m.source},${row.raw}::jsonb,${m.observations},${m.fetched_at}::timestamptz) on conflict(dataset,chunk_key) do nothing`;
    const [valid]=await tx<{ok:boolean}[]>`select source=${m.source} and observations=${m.observations} and fetched_at=${m.fetched_at}::timestamptz and octet_length(payload::text)=${Number(m.bytes)} and md5(payload::text)=${m.checksum} and encode(sha256(convert_to(payload::text,'UTF8')),'hex')=${hash} ok from research.training_history_chunks where dataset=${plan.dataset} and chunk_key=${m.chunk_key}`;
    if(!valid?.ok)throw Error("Target chunk verification failed");
    await tx`insert into research.chunk_verifications(dataset,chunk_key,source_md5,payload_sha256,source_bytes,observations) values(${plan.dataset},${m.chunk_key},${m.checksum},${hash},${Number(m.bytes)},${m.observations}) on conflict(dataset,chunk_key) do nothing`;
    await tx`update research.migration_batches set copied_chunks=copied_chunks+1,copied_observations=copied_observations+${m.observations} where id=${plan.id} and status='running'`;
   });
   copied++;
  }
  await db`update research.migration_batches set status='verified',finished_at=now() where id=${plan.id} and status='running'`;
  return {status:"batch_verified",dataset:plan.dataset,chunks:copied,estimatedTransferBytes:plan.bytes};
 }catch{
  await db`update research.migration_batches set status='failed',error='Copy or verification failed; verified chunks retained',finished_at=now() where id=${plan.id} and status='running'`;
  return {status:"failed",dataset:plan.dataset,reason:"Copy or verification failed"};
 }
}
