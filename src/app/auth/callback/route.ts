import { NextResponse, type NextRequest } from "next/server";
/** Legacy Supabase links are no longer accepted. */
export function GET(request: NextRequest) {
  return NextResponse.redirect(new URL("/login?error=callback", request.url));
}
