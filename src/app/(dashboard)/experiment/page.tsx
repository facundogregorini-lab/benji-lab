import { requireAdmin } from "@/lib/auth/server";
import { sql } from "@/lib/db";
import { getConfig, getCurrentExperiment, getLatestUniverse, getParticipants } from "@/lib/data/repo";
import { Badge, Card, CardBody, CardHeader, Empty, PageHeader, Table, Td, Th } from "@/components/ui";
import { fmtDate, fmtDateTime, fmtPct } from "@/lib/format";

export default async function ExperimentPage() {
  await requireAdmin();
  const exp = await getCurrentExperiment();
  if (!exp) return <Empty title="No hay experimento" />;
  const { config: c, version } = await getConfig(exp.id);
  const parts = await getParticipants(exp.id);
  const universe = await getLatestUniverse();
  const changes = await sql()<{ id: number; changed_at: string; category: string; description: string; actor: string }[]>`
    select id, changed_at, category, description, actor from methodology_changes where experiment_id = ${exp.id} order by changed_at desc limit 100`;
  const jobs = await sql()<{ job: string; run_key: string; status: string; started_at: string; finished_at: string | null; error: string | null; trigger: string | null }[]>`
    select job, run_key, status, started_at, finished_at, error, trigger from job_runs order by started_at desc limit 30`;
  const recon = await sql()<{ at: string; status: string; diffs: unknown[] }[]>`select at, status, diffs from reconciliations order by at desc limit 10`;
  const errors = await sql()<{ at: string; source: string; message: string }[]>`select at, source, message from error_logs order by at desc limit 15`;

  const rules: [string, string][] = [
    ["Capital por participante", "USD 10.000 virtuales"],
    ["Universo", `Componentes del S&P 500 (${universe?.members.length ?? "—"} al ${universe ? fmtDate(universe.asOf) : "—"}, fuente SSGA)`],
    ["Benchmark", "SPY retorno total (dividendos reinvertidos), mismo capital y día de inicio"],
    ["Análisis / rebalanceo", `${c.analysis_frequency === "daily" ? "Diario" : "Sólo semanal"} / ${c.rebalance_frequency}`],
    ["Prohibido", "Apalancamiento, cortos, derivados, trading real"],
    ["Límites", `${fmtPct(c.risk.max_position_weight, 0, false)} por activo · ${fmtPct(c.risk.max_sector_weight, 0, false)} por sector · ${c.risk.max_positions} posiciones`],
    ["Ejecución", "Alpaca paper (paper-api.alpaca.markets), órdenes de mercado diarias, fraccionarias"],
    ["Presupuesto IA", `USD ${c.budget.monthly_limit_usd}/mes (corte duro)`],
  ];

  return (
    <>
      <PageHeader title="Experimento" description={`${exp.name} · configuración v${version}`} right={<Badge tone={exp.status === "active" ? "pos" : "neutral"}>{exp.status}</Badge>} />
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Protocolo" description="Detalle completo en EXPERIMENT_PROTOCOL.md" />
          <CardBody>
            <dl className="grid grid-cols-[180px_1fr] gap-x-4 gap-y-2 text-[13px]">
              {rules.map(([k, v]) => (
                <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>
              ))}
              <dt className="text-muted">Participantes</dt>
              <dd>{parts.map((p) => `${p.display_name}${p.start_date ? ` (desde ${p.start_date})` : ""}`).join(" · ")}</dd>
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Registro metodológico" description="Todo cambio de reglas, modelo, prompt o participantes queda registrado." />
          <CardBody className="max-h-[420px] space-y-2.5 overflow-y-auto text-[13px]">
            {changes.map((x) => (
              <div key={x.id}>
                <div className="text-[11px] text-muted">{fmtDateTime(x.changed_at)} · {x.category} · {x.actor}</div>
                <div>{x.description}</div>
              </div>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Rutinas recientes" />
          <div className="overflow-x-auto">
            <Table>
              <thead><tr><Th>Rutina</Th><Th>Clave</Th><Th>Estado</Th><Th>Inicio</Th><Th>Error</Th></tr></thead>
              <tbody>
                {jobs.map((j) => (
                  <tr key={`${j.job}:${j.run_key}`}>
                    <Td>{j.job}</Td>
                    <Td className="text-muted">{j.run_key}</Td>
                    <Td><Badge tone={j.status === "succeeded" ? "pos" : j.status === "failed" ? "neg" : "neutral"}>{j.status}</Badge></Td>
                    <Td className="whitespace-nowrap">{fmtDateTime(j.started_at)}</Td>
                    <Td className="max-w-xs truncate text-[12px] text-muted">{j.error}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {jobs.length === 0 && <Empty title="Sin ejecuciones todavía" />}
          </div>
        </Card>
        <Card>
          <CardHeader title="Conciliación y errores" description="Libro interno vs. posiciones de Alpaca paper." />
          <CardBody className="space-y-3 text-[13px]">
            {recon.map((r, i) => (
              <div key={i} className="flex items-center gap-2">
                <Badge tone={r.status === "ok" ? "pos" : r.status === "mismatch" || r.status === "error" ? "neg" : "neutral"}>{r.status}</Badge>
                <span className="text-muted">{fmtDateTime(r.at)}</span>
                {r.diffs?.length > 0 && <span className="text-[12px]">{r.diffs.length} diferencias</span>}
              </div>
            ))}
            {errors.map((e, i) => (
              <div key={`e${i}`} className="text-[12px]">
                <span className="text-neg">{e.source}</span> <span className="text-muted">{fmtDateTime(e.at)}</span>
                <div className="truncate text-muted">{e.message}</div>
              </div>
            ))}
            {recon.length === 0 && errors.length === 0 && <p className="text-muted">Sin conciliaciones ni errores registrados.</p>}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
