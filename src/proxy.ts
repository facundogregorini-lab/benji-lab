import { NextResponse, type NextRequest, type NextFetchEvent } from "next/server";
import { createNeonAuth } from "@neon/auth/next/server";

/** Only the SDK handles session refresh. Fine-grained authorization remains in requireAdmin. */
export async function proxy(request: NextRequest, event: NextFetchEvent) {
  const baseUrl = process.env.NEON_AUTH_BASE_URL;
  const secret = process.env.NEON_AUTH_COOKIE_SECRET;
  if (!baseUrl || !secret || secret.length < 32) return NextResponse.next();
  const auth = createNeonAuth({ baseUrl, cookies: { secret } });
  return auth.middleware({ loginUrl: "/login", publicRoutes: ["/login", "/auth/callback"] })(request, event);
}

export const config = {
  matcher: ["/((?!api/cron|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico)$).*)"],
};
