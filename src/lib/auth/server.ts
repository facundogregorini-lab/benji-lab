import "server-only";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createNeonAuth } from "@neon/auth/next/server";
import { adminEmails, env, flags } from "@/lib/env";
import { sql } from "@/lib/db";
import { googleSessionEmail,authorizedGoogleAdmin } from "./google";

export function neonAuth() {
  if (!flags.hasNeonAuth()) throw new Error("Neon Auth no configurado");
  return createNeonAuth({ baseUrl: env().NEON_AUTH_BASE_URL!, cookies: { secret: env().NEON_AUTH_COOKIE_SECRET! } });
}

export interface Viewer { email: string; devBypass: boolean }

/** Application authorization is server-side and fail-closed. The DB is never queried by the browser. */
export async function requireAdmin(): Promise<Viewer> {
  await connection();
  const googleEmail=await googleSessionEmail();
  if(googleEmail){
    const permitted=await authorizedGoogleAdmin(googleEmail).catch(()=>null);
    if(permitted===null)redirect("/login?error=unavailable");
    if(!permitted)redirect("/login?error=forbidden");
    return {email:googleEmail,devBypass:false};
  }
  if (!flags.hasNeonAuth()) {
    if (flags.mocksAllowed()) return { email: "dev@localhost", devBypass: true };
    redirect("/login?access=1&error=config");
  }
  const result = await neonAuth().getSession().catch(() => null);
  if (!result) redirect("/login?error=unavailable");
  const { data: session, error } = result;
  const email = session?.user?.email?.toLowerCase();
  if (error || !email) redirect("/login?access=1");
  if (session?.user?.emailVerified !== true || !adminEmails().includes(email)) redirect("/login?error=forbidden");
  if (!flags.hasDatabase()) redirect("/login?access=1&error=config");
  const rows = await sql()`select 1 from public.app_admins where lower(email) = ${email} limit 1`.catch(() => null);
  if (!rows) redirect("/login?error=unavailable");
  if (!rows.length) redirect("/login?error=forbidden");
  return { email, devBypass: false };
}
