import {createHash} from "node:crypto";
import {NEON_LIMITS,type NeonUsage} from "@/lib/infra/neon-policy";
export const MAX_BATCH_BYTES=10_000_000,MAX_BATCH_CHUNKS=20;
export type ChunkMeta={chunk_key:string;source:string;observations:number;bytes:string|number;checksum:string;fetched_at:string};
export function batchAllowance(source:NeonUsage,dest:NeonUsage){
 // Reserve 30% of each project's transfer quota for operational traffic / metering lag.
 const limit=.70*NEON_LIMITS.transferBytes;
 return Math.max(0,Math.floor(Math.min(MAX_BATCH_BYTES,limit-source.transferBytes,limit-dest.transferBytes)));
}
export function selectChunkBatch(rows:ChunkMeta[],allowance:number){
 let bytes=0;const chosen:ChunkMeta[]=[];
 if(!Number.isFinite(allowance)||allowance<=0)return {chosen,bytes};
 for(const m of rows.slice(0,MAX_BATCH_CHUNKS)){
  const n=Number(m.bytes);
  if(!Number.isSafeInteger(n)||n<0||!Number.isSafeInteger(m.observations)||m.observations<0||!/^[0-9a-f]{32}$/.test(m.checksum))throw Error("Invalid source chunk metadata");
  // Includes source response, destination parameters, protocol framing and verification.
  const reserve=Math.ceil(n*3)+8192;
  if(bytes+reserve>allowance)break;
  bytes+=reserve;chosen.push(m);
 }
 return {chosen,bytes};
}
export function verifyChunk(raw:string,m:ChunkMeta){
 if(Buffer.byteLength(raw,"utf8")!==Number(m.bytes)||createHash("md5").update(raw,"utf8").digest("hex")!==m.checksum)throw Error("Source chunk changed");
 return createHash("sha256").update(raw,"utf8").digest("hex");
}
