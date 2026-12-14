import "server-only";
import postgres from "postgres";
import {env} from "@/lib/env";
let pool:ReturnType<typeof postgres>|undefined;
/** Explicit isolated connection. Never silently falls back to DATABASE_URL. */
export function researchSql(){
 const url=env().RESEARCH_DATABASE_URL;
 if(!url)throw Error("Research database not provisioned");
 const research=new URL(url),production=env().DATABASE_URL?new URL(env().DATABASE_URL!):null;
 // Neon pooled and direct endpoint names differ only by the -pooler suffix.
 const endpoint=(u:URL)=>u.hostname.replace(/-pooler(?=\.)/,"");
 if(!production||endpoint(research)===endpoint(production))throw Error("Research must use a separate Neon endpoint");
 return pool??=postgres(url,{prepare:false,max:2,idle_timeout:15,connect_timeout:10});
}
