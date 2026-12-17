import { createHash } from "node:crypto";
import { failureCode, providerRequest, ProviderSubmissionError } from "./reliability";

/** Persist exact wire inputs and accepted response IDs, not provider secrets or hidden reasoning. */
export interface ExecutionJournal {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}
export class WorkflowPending extends Error {
  constructor(readonly step: string) { super("background_pending:" + step); this.name = "WorkflowPending"; }
}
export class UncertainSubmission extends Error {
  constructor(step: string) { super("uncertain_submission:" + step); this.name = "UncertainSubmission"; }
}
export function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export function memoryJournal(): ExecutionJournal {
  const map = new Map<string,string>();
  return { get: async key => map.get(key) ?? null, put: async (key,value) => {map.set(key,value);} };
}
export function ensureTime(deadline: number, step: string, reserveMs = 45_000) {
  if (Date.now() + reserveMs >= deadline) throw new WorkflowPending(step);
}
type ResponseRecord = { hash: string; state: "submitting" | "accepted" | "rejected"; id?: string; diagnostic?:string };
type ResponseLike = { id: string; status?: string | null };
type Operations<R extends ResponseLike> = {
  create: (timeout: number) => Promise<R>;
  retrieve: (id: string, timeout: number) => Promise<R>;
  beforeSubmit?: () => Promise<void>;
  onAccepted?: (id: string) => Promise<void>;
  onRejected?: () => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
};
/**
 * A background POST returns an ID quickly. Persist it before polling. On replay,
 * retrieve the same ID; never issue another POST for an ambiguous prior request.
 * Each GET is short, independently retryable, and the outer invocation can yield.
 */
export async function durableResponse<R extends ResponseLike>(
  journal: ExecutionJournal, step: string, request: unknown, deadline: number, ops: Operations<R>,
): Promise<R> {
  const key = "response:" + step, hash = fingerprint(request);
  const stored = await journal.get(key);
  let record: ResponseRecord | null = stored ? JSON.parse(stored) as ResponseRecord : null;
  if (record && record.hash !== hash) throw new Error("workflow_request_changed:" + step);
  if (record?.state === "submitting") throw new UncertainSubmission(step);
  if(record?.state==="rejected"){await ops.onRejected?.();throw new ProviderSubmissionError(step,{name:"ProviderRejected",status:400},record.diagnostic);}
  let response: R | undefined;
  if (!record) {
    ensureTime(deadline, step, 60_000);
    await ops.beforeSubmit?.();
    // Commit intent before any billable POST; a crash here is intentionally fail-closed.
    await journal.put(key, JSON.stringify({hash,state:"submitting"}));
    try {
      response = await providerRequest("generation", Math.min(deadline, Date.now()+60_000), ops.create);
    } catch (error) {
      // Never repeat a possibly accepted POST. The original diagnostic is retained.
      const failure=new ProviderSubmissionError(step,error);
      if(failure.rejectedWithoutResponse){
        await journal.put(key,JSON.stringify({hash,state:"rejected",diagnostic:failure.diagnostic}));
        await ops.onRejected?.();
      }
      throw failure;
    }
    if (!response.id) throw new UncertainSubmission(step);
    record = {hash,state:"accepted",id:response.id};
    await journal.put(key,JSON.stringify(record));

  }
  if (!record.id) throw new UncertainSubmission(step);
  await ops.onAccepted?.(record.id);
  const sleep = ops.sleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve,ms)));
  for (;;) {
    if (response && response.status !== "queued" && response.status !== "in_progress") return response;
    ensureTime(deadline, step, 45_000);
    try {
      response = await providerRequest("count", Math.min(deadline,Date.now()+60_000), timeout => ops.retrieve(record!.id!,timeout));
    } catch (error) {
      // The POST is accepted. Do not abandon it or resubmit on a polling outage.
      console.warn("[agent.background.poll]",step,failureCode(error));
      throw new WorkflowPending(step);
    }
    if (response.status === "queued" || response.status === "in_progress") {
      if (Date.now()+50_000>=deadline) throw new WorkflowPending(step);
      await sleep(3000);
    }
  }
}
/** Cache read-only tool results as exact JSON strings so replay recreates the same model input. */
export async function durableTool(
  journal: ExecutionJournal, step: string, request: unknown, deadline: number, execute: () => Promise<unknown>,
): Promise<unknown> {
  const key = "tool:" + step, hash = fingerprint(request);
  const stored = await journal.get(key);
  if (stored) {
    const record = JSON.parse(stored) as {hash:string; output:string};
    if (record.hash !== hash) throw new Error("workflow_tool_changed:" + step);
    return JSON.parse(record.output);
  }
  ensureTime(deadline,step);
  const value = await execute();
  const output = JSON.stringify(value ?? null);
  await journal.put(key,JSON.stringify({hash,output}));
  return JSON.parse(output);
}
