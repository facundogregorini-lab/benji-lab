import {describe,expect,it} from "vitest";
import {createHash} from "node:crypto";
import {batchAllowance,selectChunkBatch,verifyChunk,MAX_BATCH_BYTES} from "./migration-policy";
const raw='{"x": 1}',m={chunk_key:"a",source:"source",observations:1,bytes:Buffer.byteLength(raw),checksum:createHash("md5").update(raw).digest("hex"),fetched_at:"2026-12-14T00:00:00Z"};
const empty={transferBytes:0,computeSeconds:0,periodEnd:"2027-01-01T00:00:00Z",observedAt:"2026-12-14T00:00:00Z"};
describe("bounded historical migration",()=>{
 it("reserves production headroom and blocks current exhausted source",()=>{
  expect(batchAllowance({...empty,transferBytes:5358157888},empty)).toBe(0);
  expect(batchAllowance(empty,{...empty,transferBytes:3_499_999_000})).toBe(1000);
  expect(batchAllowance(empty,empty)).toBe(MAX_BATCH_BYTES);
 });
 it("never skips an oversized first chunk or exceeds allowance",()=>{
  expect(selectChunkBatch([{...m,bytes:100000000},m],MAX_BATCH_BYTES).chosen).toEqual([]);
  const result=selectChunkBatch(Array.from({length:30},(_,i)=>({...m,chunk_key:String(i)})),20000);
  expect(result.chosen).toHaveLength(2);expect(result.bytes).toBeLessThanOrEqual(20000);
 });
 it("rejects invalid metadata and payload mismatches",()=>{
  expect(()=>selectChunkBatch([{...m,bytes:NaN}],MAX_BATCH_BYTES)).toThrow();
  expect(()=>verifyChunk(raw+" ",m)).toThrow();
  expect(verifyChunk(raw,m)).toBe(createHash("sha256").update(raw).digest("hex"));
 });
});
