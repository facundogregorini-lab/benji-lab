import {NextResponse,type NextRequest} from "next/server";
import {googleEnabled,googleHandlers} from "@/lib/auth/google";
import {allowedGoogleAuthRoute,ADMIN_AUTH_ORIGIN} from "@/lib/auth/google-policy";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const unavailable=()=>NextResponse.json({error:"not found"},{status:404,headers:{"Cache-Control":"no-store"}});
export async function GET(request:NextRequest){
 const u=new URL(request.url);
 if(!googleEnabled()||u.origin!==ADMIN_AUTH_ORIGIN||!allowedGoogleAuthRoute("GET",u.pathname))return unavailable();
 return googleHandlers.GET(request);
}
export async function POST(request:NextRequest){
 const u=new URL(request.url);
 if(!googleEnabled()||u.origin!==ADMIN_AUTH_ORIGIN||request.headers.get("origin")!==ADMIN_AUTH_ORIGIN||!allowedGoogleAuthRoute("POST",u.pathname))return unavailable();
 // Auth.js validates its own CSRF token before initiating OAuth.
 return googleHandlers.POST(request);
}
