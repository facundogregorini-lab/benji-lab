import "server-only";
import {unstable_cache} from "next/cache";
import {researchSql} from "@/lib/db/research";
export async function readResearchStatus(){
 try{
  const db=await researchSql();
  const [row]=await db.begin("read only",tx=>tx<{datasets:number;expected:number;verified:number;complete:number;objects:number}[]>`select (select count(*)::int from research.dataset_inventory) datasets,(select coalesce(sum(expected_chunks),0)::int from research.dataset_inventory) expected,(select count(*)::int from research.chunk_verifications) verified,(select count(*)::int from research.dataset_inventory where status='verified') complete,(select count(*)::int from research.archive_objects where verified_at is not null) objects`);
  return row?{connected:true as const,...row}:null;
 }catch{return null;}
}
export const researchStatus=unstable_cache(readResearchStatus,["research-status-v1"],{revalidate:900});
