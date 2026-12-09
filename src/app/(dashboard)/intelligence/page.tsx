import { requireAdmin } from "@/lib/auth/server";
import { sql } from "@/lib/db";
import { aiCostForMonth, getConfig, getCurrentExperiment, getParticipants } from "@/lib/data/repo";
import { monthOf, nyDate } from "@/lib/calendar/time";
import { ParticipantTabs } from "@/components/participant-tabs";
import { Badge, Card, CardBody, CardHeader, Empty, PageHeader, Stat, Table, Td, Th } from "@/components/ui";
import { ACTION_LABEL, UNC_LABEL, fmtDateTime, fmtNum, fmtPct, fmtUsd } from "@/lib/format";
import type { Analysis } from "@/lib/agent/schema";

interface RunRow {
  id: string;
  run_type: string;
  trading_date: string;
  status: string;
  is_mock: boolean;
  dry_run: boolean;
  model_requested: string;
  model_resolved: string | null;
  prompt_version: string;
  output: Analysis | null;
  output_valid: boolean | null;
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  reasoning_tokens: number;
  cost_usd: number;
  started_at: string;
  error: string | null;
  skip_reason: string | null;
  tool_calls: { name: string }[];
}

export default async function IntelligencePage({ searchParams }: PageProps<"/intelligence">) {
  await requireAdmin();
  const exp = await getCurrentExperiment();
  if (!exp) return <Empty title="No hay experimento" />;
  const parts = (await getParticipants(exp.id)).filter((p) => p.kind === "ai_agent");
  const sp = await searchParams;
  const p = parts.find((x) => x.slug === sp.p) ?? parts[0];
  if (!p) return <Empty title="No hay participantes de IA" />;
  const { config } = await getConfig(exp.id);
  const month = await aiCostForMonth(monthOf(nyDate()));
  const runs = await sql()<RunRow[]>`
    select id, run_type, trading_date, status, is_mock, dry_run, model_requested, model_resolved, prompt_version, output, output_valid,
      input_tokens, cached_tokens, output_tokens, reasoning_tokens, cost_usd, started_at, error, skip_reason, tool_calls
    from agent_runs where participant_id = ${p.id} and model_requested <> 'human'
    order by started_at desc limit 15`;
  const last = runs.find((r) => r.output);
  const decisions = last
    ? await sql()<{ id: string; symbol: string; action: string; target_weight: number; current_weight: number | null; thesis: string; uncertainty: string; conviction: number | null; horizon: string; extraordinary: boolean; approved: boolean | null; reasons: { code: string; message: string }[] | null }[]>`
        select d.id, d.symbol, d.action, d.target_weight, d.current_weight, d.thesis, d.uncertainty, d.conviction, d.horizon, d.extraordinary,
          r.approved, r.reasons
        from decisions d left join risk_evaluations r on r.decision_id = d.id
        where d.run_id = ${last.id} order by d.target_weight desc`
    : [];
  const o = last?.output;

  return (
    <>
      <PageHeader
        title="Inteligencia IA"
        description="Resumen estructurado que devuelve cada modelo. No se solicita ni se guarda razonamiento privado (chain-of-thought)."
      />
      <ParticipantTabs parts={parts} current={p.slug} base="/intelligence" />
      <Card className="mb-6 grid grid-cols-2 md:grid-cols-4">
        <Stat label="Costo IA del mes (todos)" value={fmtUsd(month)} sub={`Límite ${fmtUsd(config.budget.monthly_limit_usd, 0)}`} tone={month > config.budget.monthly_limit_usd ? "neg" : null} />
        <Stat label="Último análisis" value={last ? last.trading_date : "—"} sub={last ? `${last.run_type} · ${last.model_resolved ?? last.model_requested}` : undefined} />
        <Stat label="Tokens (último)" value={last ? fmtNum(last.input_tokens + last.output_tokens, 0) : "—"} sub={last ? `cache ${fmtNum(last.cached_tokens, 0)} · razonamiento ${fmtNum(last.reasoning_tokens, 0)}` : undefined} />
        <Stat label="Costo (último)" value={last ? fmtUsd(last.cost_usd) : "—"} sub={last ? `${last.tool_calls?.length ?? 0} herramientas · prompt ${last.prompt_version}` : undefined} />
      </Card>

      {!o ? (
        <Card>
          <Empty title="Todavía no hay análisis">Corré un análisis de prueba desde Configuración.</Empty>
        </Card>
      ) : (
        <>
          <div className="mb-6 grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader
                title="Lectura del mercado"
                action={
                  <div className="flex gap-1.5">
                    {last!.is_mock && <Badge tone="warn">MOCK</Badge>}
                    {last!.dry_run && <Badge>dry-run</Badge>}
                  </div>
                }
              />
              <CardBody className="space-y-3 text-[13px] leading-relaxed">
                <p>{o.market_summary}</p>
                <p className="text-muted">{o.macro_assessment}</p>
                <p>{o.portfolio_assessment}</p>
                <p className="text-muted">{o.diversification_assessment}</p>
                {o.no_trade_rationale && <p className="rounded-md bg-border/50 px-3 py-2">Sin operaciones: {o.no_trade_rationale}</p>}
                <p className="text-xs text-muted">Caja objetivo: {fmtPct(o.cash_target_weight, 1, false)}</p>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Oportunidades y riesgos" />
              <CardBody className="space-y-4 text-[13px]">
                <ul className="list-disc space-y-1 pl-4">{o.top_opportunities.map((x, i) => <li key={i}>{x}</li>)}</ul>
                <ul className="list-disc space-y-1 pl-4 text-muted">{o.top_risks.map((x, i) => <li key={i}>{x}</li>)}</ul>
              </CardBody>
            </Card>
          </div>

          <Card className="mb-6">
            <CardHeader title="Decisiones del último análisis" description="Cada decisión pasa por el motor de riesgo determinístico antes de generar una orden." />
            <div className="overflow-x-auto">
              <Table>
                <thead>
                  <tr>
                    <Th>Activo</Th>
                    <Th>Acción</Th>
                    <Th className="text-right">Peso actual → objetivo</Th>
                    <Th>Tesis</Th>
                    <Th>Incertidumbre</Th>
                    <Th>Riesgo</Th>
                  </tr>
                </thead>
                <tbody>
                  {decisions.map((d) => (
                    <tr key={d.id} className="align-top">
                      <Td className="font-medium">
                        {d.symbol}
                        {d.extraordinary && <Badge tone="warn" className="ml-1.5">extraordinaria</Badge>}
                      </Td>
                      <Td>{ACTION_LABEL[d.action]}</Td>
                      <Td className="tabular whitespace-nowrap text-right">
                        {fmtPct(d.current_weight, 1, false)} → {fmtPct(d.target_weight, 1, false)}
                      </Td>
                      <Td className="max-w-xl text-[12px] text-muted">{d.thesis}<div className="mt-1 text-[11px]">Horizonte: {d.horizon}</div></Td>
                      <Td>{UNC_LABEL[d.uncertainty]}</Td>
                      <Td>
                        {d.approved == null ? "—" : d.approved ? <Badge tone="pos">Aprobada</Badge> : <Badge tone="neg" title={d.reasons?.map((r) => r.message).join("\n")}>{d.reasons?.map((r) => r.code).join(", ")}</Badge>}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </Card>
        </>
      )}

      <Card>
        <CardHeader title="Historial de corridas" />
        <div className="overflow-x-auto">
          <Table>
            <thead>
              <tr>
                <Th>Inicio</Th>
                <Th>Tipo</Th>
                <Th>Estado</Th>
                <Th>Modelo</Th>
                <Th className="text-right">Costo</Th>
                <Th>Detalle</Th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <Td className="whitespace-nowrap">{fmtDateTime(r.started_at)}</Td>
                  <Td>{r.run_type}</Td>
                  <Td>
                    <Badge tone={r.status === "succeeded" ? "pos" : r.status === "failed" ? "neg" : "neutral"}>{r.status}</Badge>
                    {r.is_mock && <Badge tone="warn" className="ml-1">MOCK</Badge>}
                  </Td>
                  <Td className="text-muted">{r.model_resolved ?? r.model_requested}</Td>
                  <Td className="tabular text-right">{fmtUsd(r.cost_usd)}</Td>
                  <Td className="max-w-md truncate text-[12px] text-muted">{r.error ?? r.skip_reason ?? (r.output_valid === false ? "Salida inválida" : "")}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      </Card>
    </>
  );
}
