"use server";
import {requireBetaOwner,validEmail} from "@/lib/auth/beta";
import {adminEmails} from "@/lib/env";
import {sql} from "@/lib/db";
import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
export async function saveInvitation(fd:FormData){
 const owner=await requireBetaOwner();
 const email=String(fd.get("email")??"").trim().toLowerCase();
 const status=String(fd.get("status")??"approved"),model=String(fd.get("model")??"none");
 const monthly=Number(fd.get("monthly")??0),run=Number(fd.get("run")??0),daily=Number(fd.get("daily")??0);
 if(!validEmail(email)||adminEmails().includes(email)||!["approved","revoked","pending"].includes(status)||!["none","gpt-6.2-sol","gpt-6.3-astra","gpt-6.2-astra"].includes(model)||!Number.isFinite(monthly)||monthly<0||monthly>100||!Number.isFinite(run)||run<0||run>5||run>monthly||!Number.isInteger(daily)||daily<0||daily>5||((model==="none")&&(monthly!==0||run!==0||daily!==0)))redirect("/invitations?error=policy");
 await sql().begin(async tx=>{
 await tx`insert into public.app_beta_access(email,status,allowed_model,monthly_limit_usd,max_run_usd,max_runs_per_day,approved_by)
 values(${email},${status},${model},${monthly},${run},${daily},${owner.email})
 on conflict(email) do update set status=excluded.status,allowed_model=excluded.allowed_model,monthly_limit_usd=excluded.monthly_limit_usd,max_run_usd=excluded.max_run_usd,max_runs_per_day=excluded.max_runs_per_day,approved_by=excluded.approved_by,updated_at=now()`;
 await tx`insert into public.app_beta_access_audit(email,actor,action,policy) values(${email},${owner.email},${status},${tx.json({model,monthly,run,daily})})`;
 });
 revalidatePath("/invitations");redirect("/invitations?saved=1");
}
