import { NextResponse, type NextRequest } from "next/server";
import { createNeonAuth } from "@neon/auth/next/server";

/** Only the SDK handles session refresh. Fine-grained authorization remains in requireAdmin. */
export async function proxy(request: NextRequest) {
  // Vercel Preview is SSO-protected; exact read-only probes return only health or aggregate public-market research diagnostics.
  // Keep every production route and all other preview routes under existing app auth.
  if (process.env.VERCEL_ENV === "preview" && ["/api/research/preview-health","/api/research/cloud-spy-preview","/api/research/cloud-persist-preview","/api/research/cloud-sector-preview","/api/research/cloud-portfolio-preview","/api/research/cloud-fundamental-preview","/api/research/cloud-meta-preview"].includes(request.nextUrl.pathname)) return NextResponse.next();
  const baseUrl = process.env.NEON_AUTH_BASE_URL;
  const secret = process.env.NEON_AUTH_COOKIE_SECRET;
  if (!baseUrl || !secret || secret.length < 32) return NextResponse.next();
  const auth = createNeonAuth({ baseUrl, cookies: { secret } });
  return auth.middleware({ loginUrl: "/login", publicRoutes: ["/", "/login", "/auth/callback"] })(request);
}

export const config = {
  matcher: ["/((?!api/cron|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico)$).*)"],
};
