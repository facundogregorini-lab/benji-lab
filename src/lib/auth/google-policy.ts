// Expose only OAuth initiation, callback and session lookup, not public OTP/signup/admin endpoints.
export function allowedGoogleAuthRoute(method:string,path:string){
 return method==="POST"&&path==="/api/auth/sign-in/social"||method==="GET"&&(path==="/api/auth/callback/google"||path==="/api/auth/get-session");
}
