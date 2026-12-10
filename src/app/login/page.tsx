import Link from "next/link";
import {redirect} from "next/navigation";
import {neonAuth} from "@/lib/auth/server";
import {approvedGuest} from "@/lib/auth/beta";
import {adminEmails,flags} from "@/lib/env";
import {sql} from "@/lib/db";
async function signedInDestination(){
 if(!flags.hasNeonAuth()||!flags.hasDatabase())return null;
 try{
  const {data,error}=await neonAuth().getSession();
  const email=data?.user?.email?.toLowerCase();
  if(error||!email||data?.user?.emailVerified!==true)return null;
  if(adminEmails().includes(email)){
   const rows=await sql()`select 1 from public.app_admins where lower(email)=${email} limit 1`;
   return rows.length?"/dashboard":null;
  }
  return await approvedGuest(email)?"/beta":null;
 }catch{return null;}
}
import {ChartNoAxesCombined, ArrowLeft, ShieldCheck} from "lucide-react";
import {sendOtp,verifyOtp,requestBetaAccess} from "./actions";
import {Button,Card,Input,Label} from "@/components/ui";
const ERRORS:Record<string,string>={config:"El acceso privado todavía no está configurado.",forbidden:"Tu cuenta todavía no tiene acceso.",callback:"Solicitá un código nuevo.",otp:"El código no es válido o expiró.",request:"No pudimos registrar tu solicitud. Intentá más tarde."};
export default async function LoginPage({searchParams}:PageProps<"/login">){
 const destination=await signedInDestination();
 if(destination)redirect(destination);
 const sp=await searchParams;
 const access=sp.access==="1"&&sp.error!=="forbidden";
 const sent=access&&sp.sent==="1";
 const received=sp.request==="received";
 const error=typeof sp.error==="string"?ERRORS[sp.error]:null;
 return <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-bg px-4 py-10"><Link href="/" className="inline-flex items-center gap-2 text-sm text-muted hover:text-fg"><ArrowLeft size={16}/>Volver a Benji</Link>
 <Card className="w-full max-w-md rounded-2xl border-border-strong p-7 sm:p-9"><span className="mb-5 grid h-12 w-12 place-items-center rounded-xl bg-accent/15 text-accent"><ChartNoAxesCombined size={26}/></span>
 <h1 className="text-2xl font-semibold tracking-tight">{access?"Ingresar a Benji":"Solicitar acceso a Benji Beta"}</h1>
 <p className="mt-2 text-sm leading-relaxed text-muted">{access?"Ingreso exclusivo para cuentas previamente autorizadas.":"Estamos en beta privada. Dejanos tu correo para solicitar una invitación."}</p>
 {error&&<p role="alert" className="mt-4 rounded-md bg-neg/10 px-3 py-2 text-sm text-neg">{error}</p>}
 {access?<><form action={sent?verifyOtp:sendOtp} className="mt-6 space-y-3"><div><Label htmlFor="email">Correo autorizado</Label><Input id="email" name="email" type="email" required autoComplete="email"/></div>{sent&&<><p className="text-xs text-muted">Si tu correo está autorizado, recibirás un código de seis dígitos.</p><div><Label htmlFor="otp">Código</Label><Input id="otp" name="otp" type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code"/></div></>}<Button type="submit" className="w-full">{sent?"Ingresar":"Enviar código"}</Button></form>{sent&&<Link href="/login?access=1" className="mt-4 block text-xs underline">Solicitar otro código</Link>}</>:received?<div role="status" className="mt-6 rounded-xl border border-border bg-panel-2 p-4"><p className="font-medium text-pos">Solicitud recibida</p><p className="mt-2 text-sm text-muted">El administrador revisará tu solicitud. Podrás ingresar cuando tu correo esté autorizado.</p></div>:<form action={requestBetaAccess} className="mt-6 space-y-4"><div><Label htmlFor="request-email">Correo electrónico</Label><Input id="request-email" name="email" type="email" maxLength={254} required autoComplete="email" placeholder="tu@email.com"/></div><input name="website" className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true"/><Button type="submit" className="w-full">Solicitar acceso a Benji Beta</Button></form>}
 <p className="mt-6 flex items-center gap-2 border-t border-border pt-4 text-xs text-muted"><ShieldCheck size={16} className="text-pos"/>{access?"Acceso mediante código de un solo uso.":"Acceso sujeto a aprobación. Sin consumo de IA."}</p>
 </Card></div>;
}
