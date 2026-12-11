import { describe, expect, it, vi } from "vitest";
import { durableResponse, durableTool, memoryJournal, WorkflowPending, UncertainSubmission } from "./background";

const deadline=()=>Date.now()+600_000;
type Response={id:string;status:string};
describe("durable agent workflow",()=>{
  it("retrieves the accepted response after a polling outage without a second POST",async()=>{
    const journal=memoryJournal();
    const create=vi.fn<()=>Promise<Response>>().mockResolvedValue({id:"resp_one",status:"queued"});
    const retrieve=vi.fn<()=>Promise<Response>>().mockRejectedValueOnce(Error("poll outage")).mockResolvedValue({id:"resp_one",status:"completed"});
    const beforeSubmit=vi.fn(async()=>{});
    const onAccepted=vi.fn(async()=>{});
    const ops={create,retrieve,beforeSubmit,onAccepted};
    await expect(durableResponse(journal,"decision:1",{model:"astra"},deadline(),ops)).rejects.toBeInstanceOf(WorkflowPending);
    const result=await durableResponse(journal,"decision:1",{model:"astra"},deadline(),ops);
    expect(result.status).toBe("completed");
    expect(create).toHaveBeenCalledTimes(1);
    expect(beforeSubmit).toHaveBeenCalledTimes(1);
    expect(onAccepted).toHaveBeenCalledWith("resp_one");
    expect(retrieve).toHaveBeenLastCalledWith("resp_one",expect.any(Number));
  });
  it("never retries an ambiguous paid submission",async()=>{
    const journal=memoryJournal();
    const create=vi.fn<()=>Promise<Response>>().mockRejectedValue(Error("socket closed"));
    const retrieve=vi.fn<()=>Promise<Response>>();
    await expect(durableResponse(journal,"initial",{},deadline(),{create,retrieve})).rejects.toThrow("submission_failed");
    await expect(durableResponse(journal,"initial",{},deadline(),{create,retrieve})).rejects.toBeInstanceOf(UncertainSubmission);
    expect(create).toHaveBeenCalledTimes(1);
  });
  it("rejects a changed request on replay and avoids additional spend",async()=>{
    const journal=memoryJournal();
    const create=vi.fn<()=>Promise<Response>>().mockResolvedValue({id:"r",status:"completed"});
    const retrieve=vi.fn<()=>Promise<Response>>();
    await durableResponse(journal,"initial",{input:"A"},deadline(),{create,retrieve});
    await expect(durableResponse(journal,"initial",{input:"B"},deadline(),{create,retrieve})).rejects.toThrow("workflow_request_changed");
    expect(create).toHaveBeenCalledTimes(1);
  });
  it("retains read-only tool evidence exactly rather than querying updated data",async()=>{
    const journal=memoryJournal();
    const execute=vi.fn(async()=>({z:1,a:[2,3]}));
    const first=await durableTool(journal,"news",["AAPL"],deadline(),execute);
    const next=await durableTool(journal,"news",["AAPL"],deadline(),execute);
    expect(JSON.stringify(first)).toEqual(JSON.stringify(next));
    expect(execute).toHaveBeenCalledTimes(1);
  });
  it("does not start a paid request near an invocation deadline",async()=>{
    const create=vi.fn<()=>Promise<Response>>();
    const retrieve=vi.fn<()=>Promise<Response>>();
    await expect(durableResponse(memoryJournal(),"initial",{},Date.now()+10_000,{create,retrieve})).rejects.toBeInstanceOf(WorkflowPending);
    expect(create).not.toHaveBeenCalled();
  });
});
