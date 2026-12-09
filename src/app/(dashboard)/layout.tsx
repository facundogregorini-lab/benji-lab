import { requireAdmin } from "@/lib/auth/server";
import { flags } from "@/lib/env";
import { getConfig, getCurrentExperiment } from "@/lib/data/repo";
import { Nav } from "@/components/layout/nav";
import { Badge } from "@/components/ui";
import { signOut } from "@/app/login/actions";

export default async function DashboardLayout({ children }: LayoutProps<"/">) {
  const viewer = await requireAdmin();
  const exp = flags.hasDatabase() ? await getCurrentExperiment().catch(() => null) : null;
  const cfg = exp ? (await getConfig(exp.id)).config : null;
  const killed = flags.hardKillSwitch() || cfg?.kill_switch;
  return (
    <div className="mx-auto flex min-h-dvh max-w-[1400px] flex-col md:flex-row">
      <aside className="border-b border-border px-4 py-4 md:sticky md:top-0 md:h-dvh md:w-56 md:shrink-0 md:border-b-0 md:border-r">
        <div className="mb-4 px-3">
          <div className="text-sm font-semibold tracking-tight">AI Alpha Lab</div>
          <div className="text-[11px] text-muted">IA vs. S&amp;P 500 · paper trading</div>
        </div>
        <Nav />
        <div className="mt-6 hidden space-y-1.5 px-3 text-[11px] text-muted md:block">
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="accent">Paper</Badge>
            {cfg && <Badge tone={cfg.execution_mode === "paper" ? "pos" : "warn"}>{cfg.execution_mode === "paper" ? "Ejecución paper" : "Dry-run"}</Badge>}
            {killed && <Badge tone="neg">Kill switch</Badge>}
            {exp?.is_mock && <Badge tone="warn">MOCK</Badge>}
          </div>
          <div className="truncate pt-2">{viewer.email}{viewer.devBypass && " (dev)"}</div>
          {!viewer.devBypass && (
            <form action={signOut}>
              <button className="hover:text-fg">Cerrar sesión</button>
            </form>
          )}
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-8">
        {exp?.is_mock && (
          <div className="mb-5 rounded-md border border-warn/40 bg-warn/10 px-4 py-2.5 text-[13px] text-warn">
            Datos de demostración (MOCK): faltan credenciales reales. Nada de lo que se ve aquí es un resultado real del experimento.
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
