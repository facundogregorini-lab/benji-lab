"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { supabaseServer } from "@/lib/auth/server";
import { adminEmails, env, flags } from "@/lib/env";

/** Login por enlace mágico (Supabase Auth). Sólo se envía a correos de ADMIN_EMAILS. */
export async function sendMagicLink(formData: FormData) {
  if (!flags.hasSupabaseAuth()) redirect("/login?error=config");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  // Misma respuesta para correos permitidos y no permitidos (no revela la allowlist).
  if (email && adminEmails().includes(email)) {
    const h = await headers();
    const origin = env().APP_URL ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
    const supabase = await supabaseServer();
    await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: `${origin}/auth/callback`, shouldCreateUser: true } });
  }
  redirect("/login?sent=1");
}

export async function signOut() {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  redirect("/login");
}
