"use server";
import {redirect} from "next/navigation";
import {AuthError} from "next-auth";
import {googleEnabled,googleSignIn,googleSignOut,googleSessionEmail} from "@/lib/auth/google";
import {neonAuth} from "@/lib/auth/server";
import {adminEmails,flags} from "@/lib/env";
import {approvedGuest,betaThrottle,betaIp,validEmail} from "@/lib/auth/beta";
import {sql} from "@/lib/db";
const normalize=(v:FormDataEntryValue|null)=>String(v??"").trim().toLowerCase();
export async function sendOtp(fd:FormData){
 if(!flags.hasNeonAuth()||!flags.hasDatabase())redirect("/login?access=1&error=config");
 const email=normalize(fd.get("email"));
 if(validEmail(email)){
  try{
   const admin=adminEmails().includes(email);
   if((admin||await approvedGuest(email))&&await betaThrottle("otp-email",email,3,900)&&await betaThrottle("otp-ip",await betaIp(),10,900)){
    if(admin||await betaThrottle("otp-guest-global","global",30,3600))await neonAuth().emailOtp.sendVerificationOtp({email,type:"sign-in"});
   }
  }catch{/* fail closed */}
 }
 redirect("/login?access=1&sent=1");
}
export async function verifyOtp(fd:FormData){
 if(!flags.hasNeonAuth()||!flags.hasDatabase())redirect("/login?access=1&error=config");
 const email=normalize(fd.get("email")),otp=String(fd.get("otp")??"").trim(),admin=adminEmails().includes(email);
 if(!validEmail(email)||!/^\d{6}$/.test(otp))redirect("/login?access=1&sent=1&error=otp");
 let success=false;
 try{
  if((admin||await approvedGuest(email))&&await betaThrottle("verify-email",email,6,900)&&await betaThrottle("verify-ip",await betaIp(),25,900)){
   const {data,error}=await neonAuth().signIn.emailOtp({email,otp});
   success=!error&&Boolean(data);
   if(success&&!admin)await sql()`update public.app_beta_access set last_login_at=now() where email=${email} and status='approved'`;
  }
 }catch{/* fail closed */}
 if(!success)redirect("/login?access=1&sent=1&error=otp");
 redirect(admin?"/dashboard":"/beta");
}
export async function requestBetaAccess(fd:FormData){
 const email=normalize(fd.get("email"));
 if(String(fd.get("website")??""))redirect("/request-access?request=received");
 if(!validEmail(email)||!flags.hasDatabase())redirect("/request-access?error=request");
 let ok=false;
 try{
  if(await betaThrottle("request-ip",await betaIp(),5,3600)&&await betaThrottle("request-global","global",100,86400)){
   if(!adminEmails().includes(email))await sql()`insert into public.app_beta_access(email) values(${email}) on conflict(email) do nothing`;
   ok=true;
  }
 }catch{/* fail closed */}
 redirect(ok?"/request-access?request=received":"/request-access?error=request");
}
export async function startGoogleSignIn(){
 if(!googleEnabled())redirect("/login?error=config");
 try{await googleSignIn("google",{redirectTo:"/dashboard"});}
 catch(e){if(e instanceof AuthError)redirect("/login?error=callback");throw e;}
}
export async function signOut(){
 if(googleEnabled()&&await googleSessionEmail())await googleSignOut({redirect:false});
 if(flags.hasNeonAuth())await neonAuth().signOut();
 redirect("/");
}
