import "server-only";
import {createHash} from "node:crypto";
import {headers} from "next/headers";
import {redirect} from "next/navigation";
import {requireAdmin,neonAuth} from "@/lib/auth/server";
import {sql} from "@/lib/db";
import {adminEmails,flags} from "@/lib/env";
export const validEmail=(email:string)=>email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
export async function betaOwner(email:string){
 if(!flags.hasDatabase())return false;
 const rows=await sql()`select 1 from public.app_beta_owner where lower(email)=${email}`;
 return rows.length>0;
}
export async function requireBetaOwner(){
 const viewer=await requireAdmin();
 if(viewer.devBypass||!(await betaOwner(viewer.email)))redirect("/dashboard");
 return viewer;
}
export async function approvedGuest(email:string){
 if(!flags.hasDatabase())return false;
 const rows=await sql()`select 1 from public.app_beta_access where email=${email} and status='approved'`;
 return rows.length>0;
}
export async function requireBetaGuest(){
 if(!flags.hasNeonAuth()||!flags.hasDatabase())redirect("/login?access=1");
 const {data,error}=await neonAuth().getSession();
 const email=data?.user?.email?.toLowerCase();
 if(error||!email||data?.user?.emailVerified!==true)redirect("/login?access=1");
 if(adminEmails().includes(email))redirect("/dashboard");
 const [row]=await sql()< {email:string;allowed_model:string;monthly_limit_usd:string;max_run_usd:string;max_runs_per_day:number}[]>`select email,allowed_model,monthly_limit_usd,max_run_usd,max_runs_per_day from public.app_beta_access where email=${email} and status='approved'`;
 if(!row)redirect("/login?error=forbidden");
 return row;
}
// Shared, atomic fixed-window limiter. No raw IP or email is retained in cache keys.
export async function betaThrottle(scope:string,subject:string,max:number,seconds:number){
 const digest=createHash("sha256").update(subject).digest("hex");
 const key="ratelimit:beta:"+scope+":"+digest+":"+Math.floor(Date.now()/1000/seconds);
 const rows=await sql()< {key:string}[]>`
 insert into data_cache(key,value,source,expires_at) values (${key},'{"n":1}'::jsonb,'ratelimit',now()+make_interval(secs=>${seconds*2}))
 on conflict(key) do update set value=jsonb_build_object('n',coalesce((data_cache.value->>'n')::int,0)+1)
 where coalesce((data_cache.value->>'n')::int,0)<${max} returning key`;
 return rows.length>0;
}
export async function betaIp(){
 const h=await headers();
 return (h.get("x-vercel-forwarded-for")||h.get("x-real-ip")||"unknown").split(",")[0].trim().slice(0,128);
}
