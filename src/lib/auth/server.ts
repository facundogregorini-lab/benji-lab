import "server-only";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createServerClient } from "@supabase/ssr";
import { adminEmails, env, flags } from "@/lib/env";

export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(env().NEXT_PUBLIC_SUPABASE_URL!, env().NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // llamado desde un Server Component: el proxy refresca la sesión
        }
      },
    },
  });
}

export interface Viewer {
  email: string;
  devBypass: boolean;
}

/**
 * Exige un usuario autenticado y presente en ADMIN_EMAILS. Sin Supabase configurado, sólo en
 * desarrollo con ALLOW_MOCKS=true se permite un acceso local marcado como "dev".
 */
export async function requireAdmin(): Promise<Viewer> {
  await connection(); // todo el dashboard se renderiza por request (datos vivos, sesión)
  if (!flags.hasSupabaseAuth()) {
    if (flags.mocksAllowed()) return { email: "dev@localhost", devBypass: true };
    redirect("/login?error=config");
  }
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email?.toLowerCase();
  if (!email) redirect("/login");
  if (!adminEmails().includes(email)) redirect("/login?error=forbidden");
  return { email, devBypass: false };
}
