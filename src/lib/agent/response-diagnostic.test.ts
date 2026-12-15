import {describe,it,expect} from "vitest";
import {hasReportedUsage,responseDiagnostic} from "./response-diagnostic";
describe("provider response accounting",()=>{
 it("identifies credit exhaustion without inventing token usage",()=>{
  const r={status:"failed",error:{code:"credit_balance_exhausted"},usage:null};
  expect(responseDiagnostic("research",r)).toBe("research_provider_failed:credit_balance_exhausted:usage_unverified");
  expect(hasReportedUsage(r.usage)).toBe(false);
 });
 it("separates truncated responses from credits and budget errors",()=>{
  expect(responseDiagnostic("research",{status:"incomplete",incomplete_details:{reason:"max_output_tokens"},usage:{input_tokens:100,output_tokens:50}})).toBe("research_provider_incomplete:max_output_tokens");
 });
 it("keeps unknown usage fail-closed even for completed responses",()=>{
  expect(responseDiagnostic("decision",{status:"completed"})).toBe("decision_usage_unverified");
  expect(hasReportedUsage({input_tokens:0,output_tokens:0})).toBe(true);
  expect(hasReportedUsage({input_tokens:-1,output_tokens:0})).toBe(false);
  expect(responseDiagnostic("research",{status:"completed",usage:{input_tokens:200,output_tokens:50}})).toBeNull();
 });
 it("never stores arbitrary provider error text",()=>{expect(responseDiagnostic("research",{status:"failed",error:{code:"private text with spaces"}})).toBe("research_provider_failed:no_code:usage_unverified");});
});
