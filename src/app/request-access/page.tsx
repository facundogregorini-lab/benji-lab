import Link from "next/link";
import {ChartNoAxesCombined,ArrowLeft,ShieldCheck} from "lucide-react";
import {requestBetaAccess} from "@/app/login/actions";
import {Button,Card,Input,Label} from "@/components/ui";
export default async function RequestAccess({searchParams}:PageProps<"/request-access">){
 const sp=await searchParams,received=sp.request==="received";
 return <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-bg px-4 py-10"><Link href="/" className="inline-flex items-center gap-2 text-sm text-muted hover:text-fg"><ArrowLeft size={16}/>Volver a Benji</Link>
 <Card className="w-full max-w-md rounded-2xl border-border-strong p-7 sm:p-9"><span className="mb-5 grid h-12 w-12 place-items-center rounded-xl bg-accent/15 text-accent"><ChartNoAxesCombined size={26}/></span><h1 className="text-2xl font-semibold tracking-tight">Solicitar acceso a Benji Beta</h1><p className="mt-2 text-sm text-muted">Estamos en beta privada. Dejanos tu correo para solicitar una invitación.</p>
 {sp.error==="request"&&<p role="alert" className="mt-4 rounded-md bg-neg/10 px-3 py-2 text-sm text-neg">No pudimos registrar tu solicitud. Intentá más tarde.</p>}
 {received?<div role="status" className="mt-6 rounded-xl border border-border bg-panel-2 p-4"><p className="font-medium text-pos">Solicitud recibida</p><p className="mt-2 text-sm text-muted">El administrador revisará tu acceso.</p></div>:<form action={requestBetaAccess} className="mt-6 space-y-4"><div><Label htmlFor="request-email">Correo electrónico</Label><Input id="request-email" name="email" type="email" maxLength={254} required autoComplete="email" placeholder="tu@email.com"/></div><input name="website" className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true"/><Button type="submit" className="w-full">Solicitar acceso a Benji Beta</Button></form>}
 <p className="mt-6 flex items-center gap-2 border-t border-border pt-4 text-xs text-muted"><ShieldCheck size={16} className="text-pos"/>Acceso sujeto a aprobación. Sin consumo de IA.</p><Link href="/login" className="mt-5 block text-center text-sm text-accent">Ya tengo acceso · Ingresar</Link></Card></div>;
}
