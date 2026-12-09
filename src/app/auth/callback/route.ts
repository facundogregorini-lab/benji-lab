import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/auth/server";

/** Intercambia el código del enlace mágico por una sesión (cookies httpOnly). */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const to = request.nextUrl.clone();
  to.search = "";
  if (code) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      to.pathname = "/";
      return NextResponse.redirect(to);
    }
  }
  to.pathname = "/login";
  to.searchParams.set("error", "callback");
  return NextResponse.redirect(to);
}
