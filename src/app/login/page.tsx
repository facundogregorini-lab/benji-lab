import Link from "next/link";
import {redirect} from "next/navigation";
import {neonAuth} from "@/lib/auth/server";
import {approvedGuest} from "@/lib/auth/beta";
import {adminEmails,flags} from "@/lib/env";
import {googleEnabled,googleSessionEmail,authorizedGoogleAdmin} from "@/lib/auth/google";
import {sql} from "@/lib/db";
import {ChartNoAxesCombined,ArrowLeft,ShieldCheck} from "lucide-react";
import {sendOtp,verifyOtp} from "./actions";
import {GoogleSignIn} from "./google-sign-in";
import {Button,Card,Input,Label} from "@/components/ui";
export const dynamic="force-dynamic";
async function signedInDestination(){
 const googleEmail=await googleSessionEmail();
 if(googleEmail){try{return {destination:await authorizedGoogleAdmin(googleEmail)?"/dashboard":null,unavailable:false};}catch{return {destination:null,unavailable:true};}}
 if(!flags.hasNeonAuth()||!flags.hasDatabase())return {destination:null,unavailable:true};
 try{
  const {data,error}=await neonAuth().getSession();
  const email=data?.user?.email?.toLowerCase();
  if(error||!email||data?.user?.emailVerified!==true)return {destination:null,unavailable:false};
  if(adminEmails().includes(email)){
   const rows=await sql()`select 1 from public.app_admins where lower(email)=${email} limit 1`;
   return {destination:rows.length?"/dashboard":null,unavailable:false};
  }
  return {destination:await approvedGuest(email)?"/beta":null,unavailable:false};
 }catch{return {destination:null,unavailable:true};}
}
const ERRORS:Record<string,string>={AccessDenied:"Esta cuenta de Google no está autorizada para administrar Benji.",Configuration:"No se pudo completar el acceso con Google. Volvé a intentarlo o usá el código por correo.",OAuthCallbackError:"No se pudo completar el ingreso con Google. Volvé a intentarlo.",config:"El acceso privado todavía no está configurado.",forbidden:"Esta cuenta no tiene acceso. Usá tu cuenta autorizada.",callback:"No se pudo completar el ingreso. Volvé a intentarlo.",otp:"El código no es válido o expiró.",unavailable:"El servicio de autenticación o la base de datos no están disponibles. Tu cuenta no perdió sus permisos."};
export default async function LoginPage({searchParams}:PageProps<"/login">){
 const sp=await searchParams;
 if(sp.request==="received"||sp.error==="request")redirect(sp.request==="received"?"/request-access?request=received":"/request-access?error=request");
 const session=await signedInDestination();
 if(session.destination)redirect(session.destination);
 const google=googleEnabled();
 const sent=sp.sent==="1",error=typeof sp.error==="string"?ERRORS[sp.error]:session.unavailable?ERRORS.unavailable:null;
 return <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-bg px-4 py-10"><Link href="/" className="inline-flex items-center gap-2 text-sm text-muted hover:text-fg"><ArrowLeft size={16}/>Volver a Benji</Link>
 <Card className="w-full max-w-md rounded-2xl border-border-strong p-7 sm:p-9"><span className="mb-5 grid h-12 w-12 place-items-center rounded-xl bg-accent/15 text-accent"><ChartNoAxesCombined size={26}/></span>
 <h1 className="text-2xl font-semibold tracking-tight">Ingresar a Benji</h1><p className="mt-2 text-sm leading-relaxed text-muted">Tu laboratorio de inversión. Ingresá con una cuenta autorizada.</p>
 {error&&<p role="alert" className="mt-4 rounded-md bg-neg/10 px-3 py-2 text-sm text-neg">{error}</p>}
 {google&&!sent&&<div className="mt-6"><GoogleSignIn/><p className="mt-4 text-center text-xs text-muted">O ingresá con un código por correo</p></div>}
 <form action={sent?verifyOtp:sendOtp} className="mt-6 space-y-3"><div><Label htmlFor="email">Correo autorizado</Label><Input id="email" name="email" type="email" required autoComplete="email"/></div>{sent&&<><p className="text-xs text-muted">Si tu correo está autorizado, recibirás un código de seis dígitos.</p><div><Label htmlFor="otp">Código</Label><Input id="otp" name="otp" type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code"/></div></>}<Button type="submit" className="w-full">{sent?"Ingresar":"Enviar código"}</Button></form>
 {sent&&<Link href="/login" className="mt-4 block text-xs underline">Solicitar otro código</Link>}
 <p className="mt-6 flex items-center gap-2 border-t border-border pt-4 text-xs text-muted"><ShieldCheck size={16} className="text-pos"/>{google?"Google: sesión renovable de 30 días. Solo cuentas autorizadas.":"La sesión se conserva mientras siga vigente. Solo cuentas autorizadas."}</p>
 <Link href="/request-access" className="mt-5 block text-center text-sm text-accent">¿Todavía no tenés acceso? Solicitar invitación</Link>
 </Card></div>;
}
