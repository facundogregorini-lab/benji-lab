import Link from "next/link";
import {ChartNoAxesCombined, ArrowLeft, ShieldCheck} from "lucide-react";
import { sendOtp, verifyOtp, requestBetaAccess } from "./actions";
import { Button, Card, Input, Label } from "@/components/ui";

const ERRORS: Record<string,string> = {
  config: "El acceso privado todavía no está configurado.",
  forbidden: "Tu cuenta no tiene acceso a Benji.",
  callback: "Solicitá un código nuevo.",
  otp: "El código no es válido o expiró. Podés solicitar uno nuevo.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : null;
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-bg px-4 py-10"><Link href="/" className="inline-flex items-center gap-2 text-sm text-muted hover:text-fg"><ArrowLeft size={16}/>Volver a Benji</Link>
      <Card className="w-full max-w-md rounded-2xl border-border-strong p-7 sm:p-9"><span className="mb-5 grid h-12 w-12 place-items-center rounded-xl bg-accent/15 text-accent"><ChartNoAxesCombined size={26}/></span>
        <h1 className="text-2xl font-semibold tracking-tight">Ingresar a Benji</h1>
        <p className="mt-1 text-[13px] text-muted">Benji Beta · Ingresá con tu correo autorizado.</p>
        {error && <p className="mt-4 rounded-md bg-neg/10 px-3 py-2 text-[13px] text-neg">{error}</p>}
        {sp.sent && <p className="mt-4 text-[13px]">Si tu correo tiene acceso, recibirás un código de seis dígitos. Si todavía no tenés acceso, solicitá autorización.</p>}
        <form action={sp.sent ? verifyOtp : sendOtp} className="mt-5 space-y-3">
          <div><Label htmlFor="email">Correo</Label><Input id="email" name="email" type="email" required autoComplete="email" /></div>
          {sp.sent && <div><Label htmlFor="otp">Código</Label><Input id="otp" name="otp" type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code" /></div>}
          <Button type="submit" className="w-full">{sp.sent ? "Ingresar" : "Enviar código"}</Button>
        </form>
        {sp.sent && <Link className="mt-4 block text-xs underline" href="/login">Solicitar otro código</Link>}
        <details open={sp.request==="received"||sp.error==="forbidden"||sp.request==="1"} className="mt-5 rounded-xl border border-border p-4"><summary className="cursor-pointer text-sm font-semibold text-accent">¿Todavía no estás autorizado? Solicitar acceso a Benji Beta</summary>{sp.request==="received"?<p role="status" className="mt-3 text-sm text-muted">Solicitud recibida si el correo es válido. El administrador revisará tu acceso.</p>:<form action={requestBetaAccess} className="mt-3 space-y-3"><Label htmlFor="request-email">Tu correo</Label><Input id="request-email" name="email" type="email" required autoComplete="email"/><input name="website" className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true"/><Button type="submit" className="w-full">Pedir autorización</Button></form>}</details><p className="mt-6 flex items-center gap-2 border-t border-border pt-4 text-xs text-muted"><ShieldCheck size={16} className="text-pos"/>Acceso mediante código de un solo uso.</p>
      </Card>
    </div>
  );
}
