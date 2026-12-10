"use server";
import { redirect } from "next/navigation";
import { neonAuth } from "@/lib/auth/server";
import { adminEmails, flags } from "@/lib/env";

const normalize = (v: FormDataEntryValue | null) => String(v ?? "").trim().toLowerCase();

export async function sendOtp(formData: FormData) {
  if (!flags.hasNeonAuth()) redirect("/login?error=config");
  const email = normalize(formData.get("email"));
  // Do not disclose the allowlist. Only the authorized addresses receive a code.
  if (adminEmails().includes(email)) {
    try { await neonAuth().emailOtp.sendVerificationOtp({ email, type: "sign-in" }); } catch { /* generic response */ }
  }
  redirect("/login?sent=1");
}

export async function verifyOtp(formData: FormData) {
  if (!flags.hasNeonAuth()) redirect("/login?error=config");
  const email = normalize(formData.get("email"));
  const otp = String(formData.get("otp") ?? "").trim();
  if (!adminEmails().includes(email) || !/^\d{6}$/.test(otp)) redirect("/login?sent=1&error=otp");
  let success = false;
  try {
    const { data, error } = await neonAuth().signIn.emailOtp({ email, otp });
    success = !error && Boolean(data);
  } catch { /* fail closed */ }
  if (!success) redirect("/login?sent=1&error=otp");
  redirect("/dashboard");
}

export async function signOut() {
  if (flags.hasNeonAuth()) await neonAuth().signOut();
  redirect("/");
}
