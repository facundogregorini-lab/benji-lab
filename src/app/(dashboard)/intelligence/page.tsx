import {betaOwner} from "@/lib/auth/beta";
import {loadTechnicalOverview} from "@/lib/dashboard/technical-overview";
import {TechnicalIntelligence} from "@/components/technical-intelligence";
import {ChevronDown} from "lucide-react";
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
  const viewer=await requireAdmin();
  const exp = await getCurrentExperiment();
  if (!exp) return <Empty title="No hay experimento" />;
  const parts = (await getParticipants(exp.id)).filter((p) => p.kind === "ai_agent");
  const sp = await searchParams;
  const technical=(!viewer.devBypass&&await betaOwner(viewer.email)?await loadTechnicalOverview(true):[]).filter(t=>t.frequency);
  const selected=technical.find(t=>"tech-"+t.strategy===sp.p)??(!parts.length?technical[0]:undefined);
  if(selected)return <><PageHeader title="Análisis de inversión" description="Decisiones, evidencia e historial por agente."/><ParticipantTabs parts={parts} technical={technical} current={"tech-"+selected.strategy} base="/intelligence"/><TechnicalIntelligence agent={selected}/></>;
  const p = parts.find((x) => x.slug === sp.p) ?? parts[0];
  if (!p) return <Empty title="No hay participantes de IA" />;
  const { config } = await getConfig(exp.id);
  const month = await aiCostForMonth(monthOf(nyDate()));
  const runs = await sql()<RunRow[]>`
    select id, run_type, trading_date, status, is_mock, dry_run, model_requested, model_resolved, prompt_version, output, output_valid,
      input_tokens, cached_tokens, output_tokens, reasoning_tokens, cost_usd, started_at, error, skip_reason, tool_calls
    from agent_runs where participant_id = ${p.id} and model_requested <> 'human'
    order by started_at desc limit 15`;
  const last = runs.find(r=>r.output&&r.output_valid&&r.status==="succeeded"&&!r.dry_run&&!r.is_mock)??runs.find(r=>r.output&&r.output_valid&&r.status==="succeeded");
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
        title="Análisis de inversión"
        description="Decisiones, evidencia e historial por agente."
      />
      <ParticipantTabs parts={parts} technical={technical} current={p.slug} base="/intelligence" />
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
            <CardBody className="space-y-2">
              {decisions.length?decisions.map(d=><details key={d.id} className="group rounded-xl border border-border bg-bg/30 p-3 sm:p-4">
                <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
                  <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><strong className="text-base">{d.symbol}</strong><span className="text-xs font-medium text-muted">{ACTION_LABEL[d.action]??d.action}</span>{d.extraordinary&&<Badge tone="warn">Extraordinaria</Badge>}</div><p className="mt-1 text-xs text-muted">Peso: {fmtPct(d.current_weight==null?null:Number(d.current_weight),1,false)} → {fmtPct(Number(d.target_weight),1,false)}</p></div>
                  {d.approved!=null&&<Badge tone={d.approved?"pos":"neg"}>{d.approved?"Aprobada":"Rechazada"}</Badge>}
                  <ChevronDown size={18} className="shrink-0 text-muted transition-transform group-open:rotate-180"/>
                </summary>
                <div className="mt-3 space-y-3 border-t border-border pt-3">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3"><div className="rounded-lg bg-panel-2 p-2"><p className="text-xs text-muted">Incertidumbre</p><strong className="text-sm">{UNC_LABEL[d.uncertainty]??d.uncertainty??"—"}</strong></div><div className="rounded-lg bg-panel-2 p-2"><p className="text-xs text-muted">Horizonte</p><strong className="text-sm">{({"3-6m":"3–6 meses","6-12m":"6–12 meses","1-3y":"1–3 años","3y+":"Más de 3 años"} as Record<string,string>)[d.horizon]??d.horizon??"—"}</strong></div><div className="rounded-lg bg-panel-2 p-2"><p className="text-xs text-muted">Convicción</p><strong className="text-sm">{fmtPct(d.conviction==null?null:Number(d.conviction),0,false)}</strong></div></div>
                  <h4 className="text-sm font-semibold">Tesis de inversión</h4><p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-muted sm:text-[15px]">{d.thesis??"Sin tesis registrada."}</p>
                  {!!d.reasons?.length&&<div className="space-y-1"><h4 className="text-sm font-semibold">Evaluación de riesgo</h4>{d.reasons.map((r,i)=><p key={i} className="break-words text-xs text-muted">{r.message??r.code}</p>)}</div>}
                </div>
              </details>):<p className="text-sm text-muted">No hay decisiones de activos en este análisis.</p>}
            </CardBody>
          </Card>
        </>
      )}

      <Card>
        <CardHeader title="Historial de análisis" />
        <div className="hidden overflow-x-auto md:block">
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
        <CardBody className="space-y-2 md:hidden">{runs.map(r=><details key={r.id} className="group rounded-xl border border-border p-3"><summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden"><div className="min-w-0 flex-1"><p className="text-sm font-medium">{fmtDateTime(r.started_at)}</p><p className="text-xs text-muted">{r.run_type} · {fmtUsd(Number(r.cost_usd))} {r.dry_run?"· Ensayo":""}</p></div><Badge tone={r.status==="succeeded"?"pos":r.status==="failed"?"neg":"neutral"}>{r.status==="succeeded"?"Completado":r.status==="failed"?"Fallido":r.status}</Badge><ChevronDown size={16} className="text-muted group-open:rotate-180"/></summary><div className="mt-3 space-y-2 border-t border-border pt-3 text-xs text-muted"><p>{r.model_resolved??r.model_requested} · {r.prompt_version}</p>{r.is_mock&&<p>Datos de prueba (mock)</p>}{r.error||r.skip_reason?<p className="break-words">{r.error??r.skip_reason}</p>:null}{r.output?.market_summary&&<p className="break-words text-sm leading-relaxed">{r.output.market_summary}</p>}</div></details>)}</CardBody>
      </Card>
    </>
  );
}
