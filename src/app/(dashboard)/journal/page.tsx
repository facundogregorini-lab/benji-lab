import { requireAdmin } from "@/lib/auth/server";
import { sql } from "@/lib/db";
import { getCurrentExperiment, getParticipants } from "@/lib/data/repo";
import { decisionHistory } from "@/lib/intelligence/context";
import { hitRate } from "@/lib/metrics/performance";
import { nyDate } from "@/lib/calendar/time";
import { ParticipantTabs } from "@/components/participant-tabs";
import { Badge, Card, CardBody, CardHeader, Empty, PageHeader, Stat, Table, Td, Th } from "@/components/ui";
import { ACTION_LABEL, VERDICT_LABEL, fmtDate, fmtDateTime, fmtPct } from "@/lib/format";

const verdictTone = { confirmed: "pos", partially_confirmed: "pos", refuted: "neg", too_early: "neutral", inconclusive: "neutral" } as const;

export default async function JournalPage({ searchParams }: PageProps<"/journal">) {
  await requireAdmin();
  const exp = await getCurrentExperiment();
  if (!exp) return <Empty title="No hay experimento" />;
  const parts = (await getParticipants(exp.id)).filter((p) => p.kind !== "passive_benchmark");
  const sp = await searchParams;
  const p = parts.find((x) => x.slug === sp.p) ?? parts[0];
  const history = await decisionHistory(p.id, nyDate(), { limit: 60 });
  const withOutcome = history.filter((h) => h.outcome_since_decision.excess != null);
  const hits = hitRate(withOutcome.map((h) => ({ excess: (h.action === "sell" ? -1 : 1) * h.outcome_since_decision.excess! })));
  const reviews = await sql()<{ id: number; symbol: string; verdict: keyof typeof verdictTone; explanation: string; lesson: string | null; created_at: string }[]>`
    select id, symbol, verdict, explanation, lesson, created_at from thesis_reviews where participant_id = ${p.id} order by created_at desc limit 40`;
  const hyp = await sql()<{ trading_date: string; h: { id: string; hypothesis: string; status: string; evidence: string } }[]>`
    select r.trading_date, h from agent_runs r, jsonb_array_elements(r.output->'investment_hypotheses') h
    where r.participant_id = ${p.id} and r.output is not null order by r.started_at desc limit 30`;
  const reports = await sql()<{ period: string; content: { participants?: { name: string; return_month: number | null; excess_month: number | null }[] } }[]>`
    select period, content from reports where experiment_id = ${exp.id} order by period desc limit 12`;

  return (
    <>
      <PageHeader title="Diario de investigación" description="Cómo le fue a cada decisión después de tomarla, revisiones de tesis e informes mensuales. Nada de esto se reescribe." />
      <ParticipantTabs parts={parts} current={p.slug} base="/journal" />
      <Card className="mb-6 grid grid-cols-2 md:grid-cols-3">
        <Stat label="Tasa de acierto vs. SPY" value={hits.reliability === "insufficient" ? "—" : fmtPct(hits.value, 0, false)} sub={`n=${hits.n}${hits.note ? ` · ${hits.note}` : ""}`} />
        <Stat label="Decisiones evaluables" value={withOutcome.length} />
        <Stat label="Revisiones de tesis" value={reviews.length} />
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="xl:col-span-2">
          <CardHeader title="Decisiones y resultado desde entonces" description="Retorno total del activo vs. SPY desde la fecha de decisión (sólo decisiones no dry-run)." />
          <div className="overflow-x-auto">
            <Table>
              <thead>
                <tr><Th>Fecha</Th><Th>Activo</Th><Th>Acción</Th><Th className="text-right">Activo</Th><Th className="text-right">SPY</Th><Th className="text-right">Diferencia</Th><Th>Tesis</Th></tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.decision_id} className="align-top">
                    <Td className="whitespace-nowrap">{fmtDate(h.date)}</Td>
                    <Td className="font-medium">{h.symbol}</Td>
                    <Td>{ACTION_LABEL[h.action]}</Td>
                    <Td className="tabular text-right">{fmtPct(h.outcome_since_decision.asset_total_return)}</Td>
                    <Td className="tabular text-right text-muted">{fmtPct(h.outcome_since_decision.spy_total_return)}</Td>
                    <Td className="tabular text-right">{fmtPct(h.outcome_since_decision.excess)}</Td>
                    <Td className="max-w-lg text-[12px] text-muted"><div className="line-clamp-2">{h.thesis}</div></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {history.length === 0 && <Empty title="Sin decisiones ejecutables todavía" />}
          </div>
        </Card>

        <Card>
          <CardHeader title="Revisiones de tesis" description="El modelo revisa sus tesis anteriores cada semana." />
          <CardBody className="space-y-4">
            {reviews.length === 0 && <p className="text-[13px] text-muted">Sin revisiones todavía.</p>}
            {reviews.map((r) => (
              <div key={r.id} className="text-[13px]">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{r.symbol}</span>
                  <Badge tone={verdictTone[r.verdict]}>{VERDICT_LABEL[r.verdict]}</Badge>
                  <span className="text-[11px] text-muted">{fmtDateTime(r.created_at)}</span>
                </div>
                <p className="mt-1 text-muted">{r.explanation}</p>
                {r.lesson && <p className="mt-1 text-[12px]">Lección: {r.lesson}</p>}
              </div>
            ))}
          </CardBody>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Hipótesis de inversión" />
            <CardBody className="space-y-3">
              {hyp.length === 0 && <p className="text-[13px] text-muted">Sin hipótesis todavía.</p>}
              {hyp.map((x, i) => (
                <div key={i} className="text-[13px]">
                  <div className="flex items-center gap-2"><Badge>{x.h.status}</Badge><span className="text-[11px] text-muted">{fmtDate(x.trading_date)}</span></div>
                  <p className="mt-1">{x.h.hypothesis}</p>
                  <p className="text-[12px] text-muted">{x.h.evidence}</p>
                </div>
              ))}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Informes mensuales" />
            <CardBody className="space-y-2 text-[13px]">
              {reports.length === 0 && <p className="text-muted">Se generan el primer día hábil de cada mes.</p>}
              {reports.map((r) => (
                <div key={r.period} className="flex flex-wrap gap-x-4">
                  <span className="font-medium">{r.period}</span>
                  {r.content.participants?.map((x) => (
                    <span key={x.name} className="tabular text-muted">{x.name}: {fmtPct(x.return_month)} (exceso {fmtPct(x.excess_month)})</span>
                  ))}
                </div>
              ))}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
