import {describe,it,expect,vi} from "vitest";
import {summarizeAgentOutcomes,technicalCycleFailed,technicalCostLabel,technicalRetrySafe} from "./execution-outcomes";
import {durableResponse,memoryJournal} from "./background";
import {failureCode} from "./reliability";
describe("execution and accounting regressions",()=>{
 it("doesn't treat polling a terminal run as a fresh failure or success",()=>{
  expect(summarizeAgentOutcomes({buffy:{ok:false,terminal:true},cliff:{pending:true}})).toEqual({pending:true,terminal:true,failed:false});
  expect(summarizeAgentOutcomes({buffy:{ok:false},cliff:{ok:true}})).toEqual({pending:false,terminal:false,failed:true});
 });
 it("detects technical failures even when the cycle itself returned normally",()=>{
  expect(technicalCycleFailed({paper:{fills:0},results:{john:{analysis:{review:{status:"failed"}}}},next:{fills:0}})).toBe(true);
  expect(technicalCycleFailed({results:{john:{bootstrap:{review:{status:"rejected"}}}}})).toBe(true);
  expect(technicalCycleFailed({paper:{error:"reconciliation"}})).toBe(true);
  expect(technicalCycleFailed({results:{john:{analysis:{review:{pending:true}}}}})).toBe(false);
 });
 it("does not advertise an unverified reservation as actual usage",()=>{
  expect(technicalCostLabel("unverified","failed")).toBe("Costo sin conciliar");
  expect(technicalCostLabel(undefined,"failed")).toBe("Costo sin conciliar");
  expect(technicalCostLabel("confirmed","rejected")).toBe("Costo IA confirmado");
  expect(technicalRetrySafe("failed",{state:"unverified"},true,.2)).toBe(false);
  expect(technicalRetrySafe("rejected",undefined,true,.2)).toBe(false);
  expect(technicalRetrySafe("rejected",{state:"confirmed"},true,.2)).toBe(true);
  expect(technicalRetrySafe("failed",{state:"not_submitted"},false,0)).toBe(true);
 });
 it("retains a safe provider code and releases only explicitly rejected submissions",async()=>{
  const journal=memoryJournal();
  const create=vi.fn(async()=>{throw {name:"APIError",status:429,code:"insufficient_quota",message:"do not retain raw data"};});
  const retrieve=vi.fn(async()=>({id:"never",status:"completed"}));
  const onRejected=vi.fn(async()=>{});
  const ops={create,retrieve,onRejected};
  for(let i=0;i<2;i++){
   try{await durableResponse(journal,"review",{},Date.now()+120000,ops);throw Error("unexpected success");}
   catch(e){expect(failureCode(e)).toContain("429:insufficient_quota");expect(failureCode(e)).not.toContain("raw data");}
  }
  expect(create).toHaveBeenCalledTimes(1);expect(onRejected).toHaveBeenCalledTimes(2);expect(retrieve).not.toHaveBeenCalled();
 });
 it("keeps a reservation on ambiguous network failure",async()=>{
  const create=vi.fn(async()=>{throw Error("socket closed");});
  const onRejected=vi.fn(async()=>{});
  const ops={create,retrieve:vi.fn(async()=>({id:"never",status:"completed"})),onRejected};
  const journal=memoryJournal();
  await expect(durableResponse(journal,"review",{},Date.now()+120000,ops)).rejects.toThrow("submission_failed");
  await expect(durableResponse(journal,"review",{},Date.now()+120000,ops)).rejects.toThrow("uncertain_submission");
  expect(onRejected).not.toHaveBeenCalled();expect(create).toHaveBeenCalledTimes(1);
 });
});
