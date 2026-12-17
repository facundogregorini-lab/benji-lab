/** Bound provider calls to the job deadline; never repeat an ambiguously billed generation. */
export type RequestKind = "count" | "generation";
const MAX_ATTEMPTS = 3;
const RESERVE_MS = 30_000;

function metadata(error: unknown) {
  return (error && typeof error === "object" ? error : {}) as {
    name?: unknown; status?: unknown; code?: unknown; request_id?: unknown;
    message?: unknown; cause?: unknown; headers?: { get?: (name: string) => string | null };
  };
}
function safeCode(value: unknown) {
  return typeof value === "string" && /^[a-zA-Z0-9_.-]{1,100}$/.test(value) ? value : null;
}
/** Generated only from sanitized upstream metadata, never raw API error text. */
export class ProviderSubmissionError extends Error {
  readonly diagnostic:string;
  readonly rejectedWithoutResponse:boolean;
  constructor(step:string,error:unknown,recordedDiagnostic?:string){
    const safeStep=/^[a-zA-Z0-9_.:-]{1,120}$/.test(step)?step:"unknown_step";
    const diagnostic=recordedDiagnostic&&/^submission_failed:[a-zA-Z0-9_.:-]{1,350}$/.test(recordedDiagnostic)?recordedDiagnostic:"submission_failed:"+safeStep+":"+failureCode(error);
    super(diagnostic);this.name="ProviderSubmissionError";this.diagnostic=diagnostic;
    const status=metadata(error).status;
    this.rejectedWithoutResponse=typeof status==="number"&&[400,401,402,403,404,422,429].includes(status);
  }
}
export function failureCode(error: unknown): string {
  if(error instanceof ProviderSubmissionError)return error.diagnostic;
  const e = metadata(error), cause = metadata(e.cause);
  const message = typeof e.message === "string" ? e.message : "";
  // Classify known failure types, without storing arbitrary provider text or secrets.
  const category = /timeout|timed out|deadline exceeded/i.test(message) ? "timeout" :
    /socket|connection reset|network|fetch failed/i.test(message) ? "network" :
    /rate limit/i.test(message) ? "rate_limit" : null;
  return [safeCode(e.name) ?? "Error", typeof e.status === "number" ? String(e.status) : null,
    safeCode(e.code) ?? safeCode(cause.code), category,
    safeCode(e.request_id) ? "request_" + safeCode(e.request_id) : null].filter(Boolean).join(":");
}
export function retryable(error: unknown, kind: RequestKind): boolean {
  const e = metadata(error);
  if (e.status === 429) return e.code !== "insufficient_quota" && e.code !== "billing_hard_limit_reached" &&
    !/quota|billing/i.test(typeof e.message === "string" ? e.message : "");
  // Token counting is read-only. Generation with uncertain outcome may have been billed.
  return kind === "count" && ((typeof e.status === "number" && (e.status === 408 || e.status >= 500)) ||
    /connection|timeout|network/i.test(failureCode(error)));
}
export function requestTimeout(deadline: number, now = Date.now(), kind: RequestKind = "generation"): number {
  const remaining = deadline - now - RESERVE_MS;
  if (remaining < 5_000) throw new Error("deadline exceeded before provider request");
  // Frontier reasoning may need more than four minutes; keep the job deadline authoritative.
  return Math.min(kind === "generation" ? 480_000 : 60_000, remaining);
}
export async function providerRequest<T>(
  kind: RequestKind, deadline: number, call: (timeout: number) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const timeout = requestTimeout(deadline, Date.now(), kind);
    try { return await call(timeout); }
    catch (error) {
      if (attempt + 1 >= MAX_ATTEMPTS || !retryable(error, kind)) throw error;
      const retryAfter = metadata(error).headers?.get?.("retry-after");
      const seconds = retryAfter == null ? NaN : Number(retryAfter);
      const delay = Math.max(1000 * 2 ** attempt, Number.isFinite(seconds) ? seconds * 1000 : 0);
      if (delay > 15_000 || Date.now() + delay + RESERVE_MS + 5_000 > deadline) throw error;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}
