import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { runJob, todayNY, type JobName } from "@/lib/jobs/routines";
import { summarizeAgentOutcomes } from "@/lib/agent/execution-outcomes";

export const maxDuration = 800;
export const dynamic = "force-dynamic";

const JOBS: JobName[] = ["prepare", "analyze", "execute", "close", "monthly"];

function authorized(req: Request): boolean {
  const secret = env().CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function GET(req: Request, ctx: RouteContext<"/api/cron/[job]">) {
  if (process.env.VERCEL === "1" && process.env.VERCEL_ENV !== "production") return NextResponse.json({ error: "production only" }, { status: 403 });
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { job } = await ctx.params;
  if (!JOBS.includes(job as JobName)) return NextResponse.json({ error: "unknown job" }, { status: 404 });
  const started = Date.now();
  try {
    const result = await runJob(job as JobName, {
      today: todayNY(),
      force: false,
      trigger: "cron",
      deadline: started + (maxDuration - 20) * 1000,
    });
    const outcome=job==="analyze"&&result&&typeof result==="object"?summarizeAgentOutcomes(result as Record<string,unknown>):null;
    return NextResponse.json({job,ok:!outcome?.failed&&!outcome?.terminal&&!outcome?.pending,ms:Date.now()-started,result,...(outcome??{})},{status:outcome?.failed?500:outcome?.pending?202:200});
  } catch (e) {
    return NextResponse.json({ job, ok: false, error: (e as Error).message }, { status: 500 });
  }
}
