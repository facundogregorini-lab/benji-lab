import { sendMagicLink } from "./actions";
import { Button, Card, Input, Label } from "@/components/ui";

const ERRORS: Record<string, string> = {
  config: "Falta configurar Supabase Auth (NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY).",
  forbidden: "Tu cuenta no tiene acceso a este laboratorio.",
  callback: "El enlace expiró o no es válido. Pedí uno nuevo.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : null;
  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <Card className="w-full max-w-sm p-6">
        <h1 className="text-base font-semibold">AI Alpha Lab</h1>
        <p className="mt-1 text-[13px] text-muted">Acceso privado. Te enviamos un enlace por correo.</p>
        {error && <p className="mt-4 rounded-md bg-neg/10 px-3 py-2 text-[13px] text-neg">{error}</p>}
        {sp.sent ? (
          <p className="mt-4 text-[13px]">Si el correo tiene acceso, te llegará un enlace en unos minutos.</p>
        ) : (
          <form action={sendMagicLink} className="mt-5 space-y-3">
            <div>
              <Label htmlFor="email">Correo</Label>
              <Input id="email" name="email" type="email" required autoComplete="email" />
            </div>
            <Button type="submit" className="w-full">Enviar enlace</Button>
          </form>
        )}
      </Card>
    </div>
  );
}
