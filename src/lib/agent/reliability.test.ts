import { afterEach, describe, expect, it, vi } from "vitest";
import { failureCode, providerRequest, requestTimeout, retryable } from "./reliability";

afterEach(() => vi.useRealTimers());
describe("provider reliability", () => {
  it("classifies safe retries without retrying ambiguous paid requests", () => {
    expect(retryable({status:429,code:"rate_limit_exceeded"},"generation")).toBe(true);
    expect(retryable({status:429,code:"insufficient_quota"},"generation")).toBe(false);
    expect(retryable({status:500},"generation")).toBe(false);
    expect(retryable({name:"APIConnectionTimeoutError"},"generation")).toBe(false);
    expect(retryable({status:503},"count")).toBe(true);
    expect(retryable({status:400},"count")).toBe(false);
  });
  it("reserves time for persistence and caps calls", () => {
    expect(requestTimeout(1_000_000,0)).toBe(480_000);
    expect(requestTimeout(1_000_000,0,"count")).toBe(60_000);
    expect(requestTimeout(50_000,0)).toBe(20_000);
    expect(() => requestTimeout(34_999,0)).toThrow("deadline");
  });
  it("redacts arbitrary provider text but retains safe error metadata", () => {
    const code = failureCode({name:"APIError",status:503,code:"server_error",request_id:"req_123",message:"private-secret"});
    expect(code).toBe("APIError:503:server_error:request_req_123");
    expect(failureCode(new Error("request timed out"))).toContain("timeout");
  });
  it("retries explicit rate limit on the same call and stops after success", async () => {
    vi.useFakeTimers();
    const call=vi.fn<(timeout:number)=>Promise<string>>().mockRejectedValueOnce({status:429,code:"rate_limit_exceeded"}).mockResolvedValueOnce("ok");
    const result=providerRequest("generation",Date.now()+120_000,call);
    await vi.runAllTimersAsync();
    await expect(result).resolves.toBe("ok");
    expect(call).toHaveBeenCalledTimes(2);
  });
  it("does not retry uncertain paid generation failures", async () => {
    const error={status:503};
    const call=vi.fn().mockRejectedValue(error);
    await expect(providerRequest("generation",Date.now()+120_000,call)).rejects.toBe(error);
    expect(call).toHaveBeenCalledTimes(1);
  });
});
