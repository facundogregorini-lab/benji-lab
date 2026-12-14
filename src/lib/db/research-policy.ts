export const RESEARCH_PROJECT_ID="proud-mode-49586991";
export const PRODUCTION_PROJECT_ID="wild-dawn-17467669";
export const RESEARCH_SCHEMA_VERSION=1;
export function assertResearchEndpoint(productionUrl:string|undefined,researchUrl:string|undefined){
 if(!productionUrl||!researchUrl)throw Error("Separate database connections required");
 const endpoint=(value:string)=>{const u=new URL(value);if(!["postgres:","postgresql:"].includes(u.protocol)||!u.hostname)throw Error("Invalid database connection");return u.hostname.toLowerCase().replace(/-pooler(?=\.)/,"");};
 if(endpoint(productionUrl)===endpoint(researchUrl))throw Error("Research must use a separate Neon endpoint");
}
export function assertResearchIdentity(identity:{project_id:string;source_project_id:string;schema_version:number}|undefined){
 if(!identity||identity.project_id!==RESEARCH_PROJECT_ID||identity.source_project_id!==PRODUCTION_PROJECT_ID||identity.schema_version!==RESEARCH_SCHEMA_VERSION)throw Error("Unexpected research database identity");
}
