import { NextResponse, type NextRequest } from "next/server";
import { createNeonAuth } from "@neon/auth/next/server";

/** Only the SDK handles session refresh. Fine-grained authorization remains in requireAdmin. */
export async function proxy(request: NextRequest) {
  // Vercel Preview is SSO-protected; this exact read-only probe returns booleans only.
  // Keep every production route and all other preview routes under existing app auth.
  if (process.env.VERCEL_ENV === "preview" && request.nextUrl.pathname === "/api/research/preview-health") return NextResponse.next();
  const baseUrl = process.env.NEON_AUTH_BASE_URL;
  const secret = process.env.NEON_AUTH_COOKIE_SECRET;
  if (!baseUrl || !secret || secret.length < 32) return NextResponse.next();
  const auth = createNeonAuth({ baseUrl, cookies: { secret } });
  return auth.middleware({ loginUrl: "/login", publicRoutes: ["/", "/login", "/request-access", "/auth/callback", "/api/auth/sign-in/social", "/api/auth/callback/google", "/api/auth/get-session"] })(request);
}

export const config = {
  matcher: ["/((?!api/cron|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico)$).*)"],
};
