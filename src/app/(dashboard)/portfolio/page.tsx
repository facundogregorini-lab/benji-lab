import {betaOwner} from "@/lib/auth/beta";
import {loadTechnicalOverview} from "@/lib/dashboard/technical-overview";
import {TechnicalPortfolio} from "@/components/technical-portfolio";
import { requireAdmin } from "@/lib/auth/server";
import { getCurrentExperiment, getLatestUniverse, getParticipants, getSnapshots } from "@/lib/data/repo";
import { portfolioContext } from "@/lib/intelligence/context";
import { summarize, type MetricValue } from "@/lib/metrics/performance";
import { env } from "@/lib/env";
import { nyDate } from "@/lib/calendar/time";
import { ParticipantTabs } from "@/components/participant-tabs";
import { Badge, Card, CardHeader, Empty, PageHeader, Stat, Table, Td, Th } from "@/components/ui";
import { fmtNum, fmtPct, fmtUsd, tone } from "@/lib/format";

const REL = { insufficient: "Datos insuficientes", preliminary: "Preliminar", ok: "" } as const;

function Metric({ label, m, fmt }: { label: string; m: MetricValue; fmt: (x: number | null) => string }) {
  return (
    <Stat
      label={label}
      value={m.reliability === "insufficient" ? "—" : fmt(m.value)}
      sub={m.reliability !== "ok" ? `${REL[m.reliability]} · n=${m.n}` : `n=${m.n}`}
      hint={m.reliability === "preliminary" ? <Badge tone="warn">inestable</Badge> : undefined}
    />
  );
}

export default async function PortfolioPage({ searchParams }: PageProps<"/portfolio">) {
  const viewer=await requireAdmin();
  const exp = await getCurrentExperiment();
  if (!exp) return <Empty title="No hay experimento" />;
  const parts = (await getParticipants(exp.id)).filter((p) => p.kind !== "passive_benchmark");
  const sp = await searchParams;
  const books=!viewer.devBypass&&await betaOwner(viewer.email)?await loadTechnicalOverview(true):[];
  const technical=books.filter(t=>t.frequency);
  const selected=technical.find(t=>"tech-"+t.strategy===sp.p);
  if(selected)return <><PageHeader title="Carteras" description="Capital, posiciones y operaciones por agente."/><ParticipantTabs parts={parts} technical={technical} current={"tech-"+selected.strategy} base="/portfolio"/><TechnicalPortfolio agent={selected} benchmark={books.find(t=>t.strategy==="spy")}/></>;
  if(!parts.length&&technical.length)return <><PageHeader title="Carteras"/><ParticipantTabs parts={parts} technical={technical} current={"tech-"+technical[0].strategy} base="/portfolio"/><TechnicalPortfolio agent={technical[0]} benchmark={books.find(t=>t.strategy==="spy")}/></>;
  if(!parts.length)return <Empty title="No hay carteras"/>;
  const p = parts.find((x) => x.slug === sp.p) ?? parts[0];
  const bm = (await getParticipants(exp.id)).find((x) => x.kind === "passive_benchmark")!;
  const universe = await getLatestUniverse();
  const sectorOf = new Map(universe?.members.map((m) => [m.symbol, m.sector]) ?? []);
  const names = new Map(universe?.members.map((m) => [m.symbol, m.name]) ?? []);
  const port = await portfolioContext(p.id, nyDate(), sectorOf).catch(() => null);
  const pts = (rows: Awaited<ReturnType<typeof getSnapshots>>) => rows.filter((s) => exp.is_mock || !s.is_mock).map((s) => ({ date: String(s.date).slice(0, 10), value: Number(s.total_value) }));
  const ps = pts(await getSnapshots(p.id));
  const bmMap = new Map(pts(await getSnapshots(bm.id)).map((x) => [x.date, x.value]));
  const aligned = ps.filter((x) => bmMap.has(x.date));
  const sm = summarize(aligned, aligned.map((x) => ({ date: x.date, value: bmMap.get(x.date)! })), env().RISK_FREE_RATE_ANNUAL);

  return (
    <>
      <PageHeader title="Carteras" description="Capital, posiciones y operaciones por agente." />
      <ParticipantTabs parts={parts} technical={technical} current={p.slug} base="/portfolio" />
      {!port || port.total_value === 0 ? (
        <Card>
          <Empty title="Sin capital todavía">El capital de USD 10.000 se deposita cuando se inicia el experimento.</Empty>
        </Card>
      ) : (
        <>
          <Card className="mb-6 grid grid-cols-2 divide-border md:grid-cols-4 md:divide-x">
            <Stat label="Valor total" value={fmtUsd(port.total_value)} sub={`Caja ${fmtUsd(port.cash)} (${fmtPct(port.cash_weight, 1, false)})`} />
            <Stat label="Retorno acumulado" value={fmtPct(sm.cumulativeReturn)} tone={tone(sm.cumulativeReturn)} sub={`S&P: ${fmtPct(sm.benchmarkCumulativeReturn)}`} />
            <Stat label="P&L no realizado" value={fmtUsd(port.unrealized_pl)} tone={tone(port.unrealized_pl)} sub={`Realizado ${fmtUsd(port.realized_pl)}`} />
            <Stat label="Máximo drawdown" value={fmtPct(aligned.length > 1 ? sm.maxDrawdown : null)} sub={`S&P: ${fmtPct(aligned.length > 1 ? sm.benchmarkMaxDrawdown : null)}`} />
          </Card>
          <Card className="mb-6 grid grid-cols-2 md:grid-cols-5">
            <Metric label="Alpha anual (Jensen)" m={sm.alphaAnnualized} fmt={(x) => fmtPct(x)} />
            <Metric label="Beta" m={sm.beta} fmt={(x) => fmtNum(x)} />
            <Metric label="Volatilidad anual" m={sm.annualizedVolatility} fmt={(x) => fmtPct(x, 1, false)} />
            <Metric label="Sharpe" m={sm.sharpe} fmt={(x) => fmtNum(x)} />
            <Metric label="Information ratio" m={sm.informationRatio} fmt={(x) => fmtNum(x)} />
          </Card>
          <Card>
            <CardHeader title={`Posiciones (${port.positions.length})`} description={`Precios al ${port.as_of_prices}`} />
            <div className="overflow-x-auto">
              <Table>
                <thead>
                  <tr>
                    <Th>Activo</Th>
                    <Th>Sector</Th>
                    <Th className="text-right">Cantidad</Th>
                    <Th className="text-right">Costo prom.</Th>
                    <Th className="text-right">Precio</Th>
                    <Th className="text-right">Peso</Th>
                    <Th className="text-right">Resultado</Th>
                  </tr>
                </thead>
                <tbody>
                  {port.positions.map((x) => (
                    <tr key={x.symbol}>
                      <Td>
                        <span className="font-medium">{x.symbol}</span> <span className="text-[11px] text-muted">{names.get(x.symbol)}</span>
                      </Td>
                      <Td className="text-muted">{x.sector}</Td>
                      <Td className="tabular text-right">{fmtNum(x.qty, 4)}</Td>
                      <Td className="tabular text-right">{fmtUsd(x.avg_cost)}</Td>
                      <Td className="tabular text-right">{fmtUsd(x.price)}</Td>
                      <Td className="tabular text-right">{fmtPct(x.weight, 1, false)}</Td>
                      <Td className={`tabular text-right ${tone(x.unrealized_return) === "pos" ? "text-pos" : tone(x.unrealized_return) === "neg" ? "text-neg" : ""}`}>{fmtPct(x.unrealized_return)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              {port.positions.length === 0 && <Empty title="100% en efectivo" />}
            </div>
          </Card>
        </>
      )}
    </>
  );
}
