/** Google-only verified admin identity; provider-supplied OIDC claims, never a form value. */
export const SESSION_MAX_AGE=30*24*60*60;
export const ADMIN_AUTH_ORIGIN="https://benji-lab.vercel.app";
export function googleAuthConfigured(e:Record<string,string|undefined>){
 return e.VERCEL_ENV==="production"&&e.AUTH_URL===ADMIN_AUTH_ORIGIN&&!!e.AUTH_GOOGLE_ID?.trim()&&!!e.AUTH_GOOGLE_SECRET?.trim()&&(e.AUTH_SECRET?.length??0)>=32;
}
export function verifiedGoogleEmail(provider:string|undefined,profile:unknown,allowed:string[]):string|null{
 if(provider!=="google"||!profile||typeof profile!=="object")return null;
 const p=profile as Record<string,unknown>;
 if(p.email_verified!==true||typeof p.email!=="string"||typeof p.sub!=="string"||!p.sub)return null;
 const email=p.email.trim().toLowerCase();
 return allowed.includes(email)?email:null;
}
export function verifiedTokenEmail(token:Record<string,unknown>,allowed:string[]):string|null{
 if(token.benjiGoogleVerified!==true||typeof token.email!=="string")return null;
 const email=token.email.trim().toLowerCase();
 return allowed.includes(email)?email:null;
}
export function allowedGoogleAuthRoute(method:string,path:string){
 return (method==="GET"&&["/api/auth/callback/google","/api/auth/session","/api/auth/error","/api/auth/csrf","/api/auth/providers"].includes(path))||
  (method==="POST"&&path==="/api/auth/signin/google");
}
