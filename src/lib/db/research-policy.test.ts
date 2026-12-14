import {describe,it,expect} from "vitest";
import {assertResearchEndpoint,assertResearchIdentity,RESEARCH_PROJECT_ID,PRODUCTION_PROJECT_ID} from "./research-policy";
describe("research isolation",()=>{
 it("rejects missing and identical endpoints including pooled aliases",()=>{
  expect(()=>assertResearchEndpoint(undefined,"postgres://user@ep-research.example/db")).toThrow();
  expect(()=>assertResearchEndpoint("postgres://user@ep-prod.example/db","postgres://other@ep-prod-pooler.example/other")).toThrow();
  expect(()=>assertResearchEndpoint("postgres://user@ep-prod.example/db","postgres://user@ep-research-pooler.example/db")).not.toThrow();
 });
 it("requires the exact installed research schema marker",()=>{
  const marker={project_id:RESEARCH_PROJECT_ID,source_project_id:PRODUCTION_PROJECT_ID,schema_version:1};
  expect(()=>assertResearchIdentity(marker)).not.toThrow();
  expect(()=>assertResearchIdentity(undefined)).toThrow();
  expect(()=>assertResearchIdentity({...marker,project_id:PRODUCTION_PROJECT_ID})).toThrow();
  expect(()=>assertResearchIdentity({...marker,schema_version:2})).toThrow();
 });
});
