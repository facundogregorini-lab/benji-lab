import Link from "next/link";
import { requireAdmin } from "@/lib/auth/server";
import { latestRalliesBenchmark } from "@/lib/intelligence/sources/rallies";
import { env } from "@/lib/env";
import { loadCompetition } from "@/lib/dashboard/competition";
import { CompetitionChart } from "@/components/charts/competition-chart";
import { Badge, Card, CardBody, CardHeader, Empty, PageHeader, Table, Td, Th } from "@/components/ui";
import { SIG_LABEL, fmtDate, fmtP, fmtPct, fmtUsd } from "@/lib/format";
import { MIN_OBS_TEST } from "@/lib/metrics/significance";

const sigTone = { outperforming_significant: "pos", underperforming: "neg", not_significant: "neutral", insufficient_data: "neutral" } as const;

export default async function OverviewPage() {
  await requireAdmin();
  const data = await loadCompetition();
  if (!data) {
    return (
      <>
        <PageHeader title="Competencia" />
        <Card>
          <Empty title="Todavía no hay experimento">
            Creá el experimento desde <Link className="underline" href="/settings">Configuración</Link>.
          </Empty>
        </Card>
      </>
    );
  }
  const external = env().RALLIES_BENCHMARK_ENABLED === "true" ? await latestRalliesBenchmark() : null;
  const series = [
    ...data.rows.map((r) => ({ key: r.key, name: r.name, color: r.color })),
    { key: data.benchmark.key, name: "S&P 500", color: data.benchmark.color, dashed: true },
  ];
  const hasData = data.points.length > 1;

  return (
    <>
      <PageHeader
        title="Competencia"
        description={
          data.experiment.startDate
            ? `USD 10.000 por participante desde el ${fmtDate(data.experiment.startDate)} · benchmark: SPY con dividendos reinvertidos`
            : "Experimento en borrador: todavía no empezó la comparación real"
        }
      />

      <Card className="mb-6">
        <CardBody className="pt-5">
          {hasData ? (
            <CompetitionChart points={data.points} series={series} />
          ) : (
            <Empty title="Sin historia todavía">El gráfico aparece después del primer cierre de mercado con el experimento activo.</Empty>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="¿Alguien le gana al S&P 500?"
          description={`Test unilateral sobre el exceso diario vs. SPY (errores Newey-West), corregido por comparaciones múltiples (Holm). Requiere al menos ${MIN_OBS_TEST} días.`}
          action={<Link href="/settings#participantes" className="text-xs text-muted hover:text-fg">+ Agregar participante</Link>}
        />
        <div className="overflow-x-auto">
          <Table>
            <thead>
              <tr>
                <Th>Participante</Th>
                <Th className="text-right">Valor</Th>
                <Th className="text-right">Retorno</Th>
                <Th className="text-right">S&amp;P mismo período</Th>
                <Th className="text-right">Exceso</Th>
                <Th className="text-right">Neto de costo IA</Th>
                <Th className="text-right">Días</Th>
                <Th className="text-right">p (Holm)</Th>
                <Th>Veredicto</Th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <Td>
                    <div className="flex items-center gap-2">
                      <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: r.color }} aria-hidden />
                      <span className="font-medium">{r.name}</span>
                    </div>
                    <div className="pl-[18px] text-[11px] text-muted">{r.kind === "human" ? "Cartera manual" : `OpenAI · ${r.model}`}</div>
                  </Td>
                  <Td className="tabular text-right">{fmtUsd(r.value)}</Td>
                  <Td className="tabular text-right">{fmtPct(r.cumulativeReturn)}</Td>
                  <Td className="tabular text-right text-muted">{fmtPct(r.benchmarkSameWindow)}</Td>
                  <Td className={`tabular text-right ${r.excessReturn != null && r.excessReturn > 0 ? "text-pos" : r.excessReturn != null && r.excessReturn < 0 ? "text-neg" : ""}`}>
                    {fmtPct(r.excessReturn)}
                  </Td>
                  <Td className="tabular text-right">{r.kind === "human" ? "—" : fmtPct(r.netOfAiCost)}</Td>
                  <Td className="tabular text-right">{r.significance.n}</Td>
                  <Td className="tabular text-right">{fmtP(r.significance.pValueAdjusted)}</Td>
                  <Td>
                    <Badge tone={sigTone[r.significance.verdict]}>{SIG_LABEL[r.significance.verdict]}</Badge>
                    {r.significance.verdict !== "outperforming_significant" && r.significance.daysNeededEstimate != null && r.significance.daysNeededEstimate > r.significance.n && (
                      <div className="mt-0.5 text-[11px] text-muted">≈{r.significance.daysNeededEstimate} días para poder afirmarlo si el ritmo se mantiene</div>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <p className="border-t border-border px-5 py-3 text-[11px] text-muted">
          “Le gana” sólo si el exceso medio es positivo y p ajustado &lt; 0,05. Un exceso positivo sin significancia puede ser suerte. Los participantes que se suman tarde se
          comparan contra el S&amp;P en su propia ventana.
        </p>
      </Card>
      <Card className="mt-6">
        <CardHeader title="Referencia externa · Rallies AI Arena" description="Referencia de terceros, separada de SPY y del cálculo de significancia del experimento." />
        <CardBody>
          {external ? (
            <div className="space-y-3 text-sm">
              <p className="text-muted">Observado: {external.value.observedAt} · No se imputan fechas, retornos ni modelos ausentes.</p>
              <details className="rounded-md border border-border p-3">
                <summary className="cursor-pointer font-medium">Consultar respuesta original del proveedor</summary>
                <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(external.value.payload, null, 2)}</pre>
              </details>
              <p className="text-xs text-muted">La comparación normalizada requiere validar identificadores de fondos, unidades y períodos con respuestas reales. No se usa este contenido para tomar decisiones.</p>
            </div>
          ) : (
            <Empty title="Sin referencia externa capturada">Conectar Rallies y habilitar RALLIES_BENCHMARK_ENABLED para guardar observaciones prospectivas.</Empty>
          )}
          <a className="mt-3 inline-block text-xs underline" href="https://rallies.ai/portfolios/arena" target="_blank" rel="noreferrer">Ver Arena en Rallies</a>
        </CardBody>
      </Card>
    </>
  );
}
