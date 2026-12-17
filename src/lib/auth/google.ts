import "server-only";
import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import {adminEmails,flags} from "@/lib/env";
import {sql} from "@/lib/db";
import {googleAuthConfigured,SESSION_MAX_AGE,verifiedGoogleEmail,verifiedTokenEmail,ADMIN_AUTH_ORIGIN} from "./google-policy";

export const googleEnabled=()=>googleAuthConfigured(process.env);
export async function authorizedGoogleAdmin(email:string){
 if(!flags.hasDatabase()||!adminEmails().includes(email))return false;
 const rows=await sql()`select 1 from public.app_admins where lower(email)=${email} limit 1`;
 return rows.length>0;
}
// Only Google OIDC, no adapter and no persisted Google access/refresh token.
// Static config keeps the Auth.js proxy wrapper synchronous at construction.
const config=NextAuth({
 providers:[Google({clientId:process.env.AUTH_GOOGLE_ID,clientSecret:process.env.AUTH_GOOGLE_SECRET,checks:["pkce","state","nonce"],authorization:{params:{scope:"openid email profile"}}})],
 secret:process.env.AUTH_SECRET,
 trustHost:true,
 basePath:"/api/auth",
 useSecureCookies:true,
 // Fresh, host-only OAuth transaction cookies; existing sessions are untouched.
 cookies:{
  state:{name:"__Host-benji-oauth-state-v2",options:{httpOnly:true,sameSite:"lax",path:"/",secure:true,maxAge:900}},
  pkceCodeVerifier:{name:"__Host-benji-oauth-pkce-v2",options:{httpOnly:true,sameSite:"lax",path:"/",secure:true,maxAge:900}},
  nonce:{name:"__Host-benji-oauth-nonce-v2",options:{httpOnly:true,sameSite:"lax",path:"/",secure:true,maxAge:900}},
 },
 session:{strategy:"jwt",maxAge:SESSION_MAX_AGE},
 jwt:{maxAge:SESSION_MAX_AGE},
 pages:{signIn:"/login",error:"/login"},
 callbacks:{
  async signIn({account,profile}){
   if(!googleEnabled())return false;
   const email=verifiedGoogleEmail(account?.provider,profile,adminEmails());
   return !!email&&await authorizedGoogleAdmin(email).catch(()=>false);
  },
  async jwt({token,account,profile}){
   if(account){
    const email=verifiedGoogleEmail(account.provider,profile,adminEmails());
    if(!email)return null;
    token.email=email;token.benjiGoogleVerified=true;
   }
   return googleEnabled()&&verifiedTokenEmail(token,adminEmails())?token:null;
  },
  async redirect({url}){
   try{const target=new URL(url,ADMIN_AUTH_ORIGIN);if(target.origin===ADMIN_AUTH_ORIGIN&&(target.pathname==="/dashboard"||target.pathname==="/login"||target.pathname==="/"))return target.href;}catch{/* use dashboard */}
   return ADMIN_AUTH_ORIGIN+"/dashboard";
  },
 }
});
export const {auth:googleAuth,handlers:googleHandlers,signIn:googleSignIn,signOut:googleSignOut}=config;
export async function googleSessionEmail():Promise<string|null>{
 if(!googleEnabled())return null;
 const session=await googleAuth().catch(()=>null);
 const email=session?.user?.email?.trim().toLowerCase();
 return email&&adminEmails().includes(email)?email:null;
}
