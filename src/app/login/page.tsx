import Link from "next/link";
import { sendOtp, verifyOtp } from "./actions";
import { Button, Card, Input, Label } from "@/components/ui";

const ERRORS: Record<string,string> = {
  config: "El acceso privado todavía no está configurado.",
  forbidden: "Tu cuenta no tiene acceso a este laboratorio.",
  callback: "Solicitá un código nuevo.",
  otp: "El código no es válido o expiró. Podés solicitar uno nuevo.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : null;
  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <Card className="w-full max-w-sm p-6">
        <h1 className="text-base font-semibold">Benji Lab</h1>
        <p className="mt-1 text-[13px] text-muted">Acceso privado · AI Alpha Lab · Paper trading</p>
        {error && <p className="mt-4 rounded-md bg-neg/10 px-3 py-2 text-[13px] text-neg">{error}</p>}
        {sp.sent && <p className="mt-4 text-[13px]">Si tu correo tiene acceso, recibirás un código de seis dígitos.</p>}
        <form action={sp.sent ? verifyOtp : sendOtp} className="mt-5 space-y-3">
          <div><Label htmlFor="email">Correo</Label><Input id="email" name="email" type="email" required autoComplete="email" /></div>
          {sp.sent && <div><Label htmlFor="otp">Código</Label><Input id="otp" name="otp" type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code" /></div>}
          <Button type="submit" className="w-full">{sp.sent ? "Ingresar" : "Enviar código"}</Button>
        </form>
        {sp.sent && <Link className="mt-4 block text-xs underline" href="/login">Solicitar otro código</Link>}
      </Card>
    </div>
  );
}
