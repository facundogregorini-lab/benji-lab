import "server-only";
import postgres from "postgres";
import {env} from "@/lib/env";
import {assertResearchEndpoint,assertResearchIdentity} from "./research-policy";
let pool:ReturnType<typeof postgres>|undefined;
/** Verify the target marker before exposing the research pool. No production fallback. */
export async function researchSql(){
 const url=env().RESEARCH_DATABASE_URL;
 assertResearchEndpoint(env().DATABASE_URL,url);
 if(!url)throw Error("Research database not provisioned");
 const candidate=pool??=postgres(url,{prepare:false,max:2,idle_timeout:15,connect_timeout:10});
 const [identity]=await candidate.begin("read only",tx=>tx<{project_id:string;source_project_id:string;schema_version:number}[]>`select project_id,source_project_id,schema_version from research.identity where singleton`);
 assertResearchIdentity(identity);
 return candidate;
}
