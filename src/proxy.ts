import {NextResponse,type NextRequest} from "next/server";
import {createNeonAuth} from "@neon/auth/next/server";
import {googleAuth,googleEnabled} from "@/lib/auth/google";
import {adminEmails} from "@/lib/env";
import {ADMIN_AUTH_ORIGIN} from "@/lib/auth/google-policy";

function legacyProxy(request:NextRequest){
 const baseUrl=process.env.NEON_AUTH_BASE_URL,secret=process.env.NEON_AUTH_COOKIE_SECRET;
 if(!baseUrl||!secret||secret.length<32)return NextResponse.next();
 const auth=createNeonAuth({baseUrl,cookies:{secret}});
 return auth.middleware({loginUrl:"/login",publicRoutes:["/","/login","/request-access","/auth/callback"]})(request);
}
// Auth.js renews a valid encrypted session cookie. Data-level permissions still
// require requireAdmin() and the existing app_admins membership on every request.
const googleProxy=googleAuth(async request=>{
 const email=request.auth?.user?.email?.toLowerCase();
 if(email&&adminEmails().includes(email))return NextResponse.next();
 return legacyProxy(request);
});
export async function proxy(request:NextRequest){
 const path=request.nextUrl.pathname;
 if(process.env.VERCEL_ENV==="preview"&&["/api/research/preview-health","/api/research/john-baseline-preview"].includes(path))return NextResponse.next();
 if(path.startsWith("/api/auth/"))return NextResponse.next();
 if(googleEnabled()&&request.nextUrl.origin===ADMIN_AUTH_ORIGIN){
  try{return await googleProxy(request,{params:Promise.resolve({})});}
  catch{console.error("Google session proxy unavailable; retaining existing authenticated fallback");return legacyProxy(request);}
 }
 return legacyProxy(request);
}
export const config={matcher:["/((?!api/cron|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico)$).*)"]};
