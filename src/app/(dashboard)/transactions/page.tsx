import { requireAdmin } from "@/lib/auth/server";
import { sql } from "@/lib/db";
import { getCurrentExperiment, getParticipants } from "@/lib/data/repo";
import { colorFor } from "@/lib/dashboard/competition";
import { Badge, Button, Card, Empty, Input, Label, PageHeader, Select } from "@/components/ui";
import { DecisionDetails, type DecisionDetail } from "@/components/decision-details";
import { ChevronDown } from "lucide-react";
import { fmtDateTime, fmtNum, fmtUsd } from "@/lib/format";

const STATUSES = ["pending", "submitted", "accepted", "partially_filled", "filled", "canceled", "expired", "rejected", "failed", "dry_run"];
const one = (v: string | string[] | undefined) => (typeof v === "string" && v.length ? v : undefined);

export default async function TransactionsPage({ searchParams }: PageProps<"/transactions">) {
  await requireAdmin();
  const exp = await getCurrentExperiment();
  if (!exp) return <Empty title="No hay experimento" />;
  const parts = (await getParticipants(exp.id)).filter((p) => p.kind !== "passive_benchmark");
  const sp = await searchParams;
  const f = {
    p: one(sp.p),
    symbol: one(sp.symbol)?.toUpperCase(),
    side: one(sp.side),
    status: one(sp.status),
    origin: one(sp.origin),
    from: one(sp.from),
    to: one(sp.to),
  };
  const part = parts.find((x) => x.slug === f.p);
  const q = sql();
  const rows = await q<{
    id: string; created_at: string; participant_id: string; symbol: string; side: string; notional: number | null; qty: number | null;
    status: string; broker: string; origin: string; filled_qty: number; filled_avg_price: number | null; filled_at: string | null;
    slippage_bps: number | null; reference_price: number | null; error: string | null; note: string | null; is_mock: boolean; decision: DecisionDetail | null;
  }[]>`
    select o.id, o.created_at, o.participant_id, o.symbol, o.side, o.notional, o.qty, o.status, o.broker, o.origin, o.filled_qty, o.filled_avg_price,
      o.filled_at, o.slippage_bps, o.reference_price, o.error, o.note, o.is_mock,
      case when d.id is null then null else jsonb_build_object('thesis',d.thesis,'target_weight',d.target_weight,'conviction',d.conviction,'uncertainty',d.uncertainty,'horizon',d.horizon,'intrinsic_value_low',d.intrinsic_value_low,'intrinsic_value_high',d.intrinsic_value_high,'valuation_method',d.valuation_method,'risks',d.risks,'invalidation_conditions',d.invalidation_conditions,'sources',d.sources,'opportunity_cost',(select x->>'opportunity_cost' from jsonb_array_elements(ar.output->'decisions') x where x->>'symbol'=d.symbol limit 1),'approved',(select re.approved from risk_evaluations re where re.decision_id=d.id limit 1)) end as decision
    from orders o left join decisions d on d.id = o.decision_id left join agent_runs ar on ar.id=d.run_id
    where o.experiment_id = ${exp.id}
      ${part ? q`and o.participant_id = ${part.id}` : q``}
      ${f.symbol ? q`and o.symbol = ${f.symbol}` : q``}
      ${f.side ? q`and o.side = ${f.side}` : q``}
      ${f.status ? q`and o.status = ${f.status}` : q``}
      ${f.origin ? q`and o.origin = ${f.origin}` : q``}
      ${f.from ? q`and o.created_at >= ${f.from}::date` : q``}
      ${f.to ? q`and o.created_at < (${f.to}::date + 1)` : q``}
    order by o.created_at desc limit 500`;
  const byId = new Map(parts.map((p) => [p.id, p]));

  return (
    <>
      <PageHeader title="Órdenes" description="Operaciones y tesis de inversión registradas. Abrí una orden para ver su fundamento, valoración y riesgos." />
      <Card className="mb-5 p-4">
        <form className="grid grid-cols-2 items-end gap-3 md:grid-cols-4 xl:grid-cols-8" method="get">
          <div>
            <Label>Participante</Label>
            <Select name="p" defaultValue={f.p ?? ""}>
              <option value="">Todos</option>
              {parts.map((p) => <option key={p.id} value={p.slug}>{p.display_name}</option>)}
            </Select>
          </div>
          <div><Label>Ticker</Label><Input name="symbol" defaultValue={f.symbol} /></div>
          <div>
            <Label>Lado</Label>
            <Select name="side" defaultValue={f.side ?? ""}><option value="">Ambos</option><option value="buy">Compra</option><option value="sell">Venta</option></Select>
          </div>
          <div>
            <Label>Estado</Label>
            <Select name="status" defaultValue={f.status ?? ""}><option value="">Todos</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</Select>
          </div>
          <div>
            <Label>Origen</Label>
            <Select name="origin" defaultValue={f.origin ?? ""}><option value="">Todos</option><option value="agent">IA</option><option value="manual">Manual</option></Select>
          </div>
          <div><Label>Desde</Label><Input type="date" name="from" defaultValue={f.from} /></div>
          <div><Label>Hasta</Label><Input type="date" name="to" defaultValue={f.to} /></div>
          <Button type="submit">Filtrar</Button>
        </form>
      </Card>
      <div className="space-y-3">
        {rows.map(r=>{
          const p=byId.get(r.participant_id);
          return <details key={r.id} className="group rounded-2xl border border-border bg-panel p-4 sm:p-5">
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 [&::-webkit-details-marker]:hidden">
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="text-lg font-semibold">{r.symbol}</span><span className={r.side==="buy"?"text-sm text-pos":"text-sm text-neg"}>{r.side==="buy"?"Compra":"Venta"}</span><Badge tone={r.status==="filled"?"pos":["rejected","failed"].includes(r.status)?"neg":"neutral"}>{({pending:"Pendiente",submitted:"Enviada",accepted:"Aceptada",partially_filled:"Parcial",filled:"Ejecutada",canceled:"Cancelada",expired:"Vencida",rejected:"Rechazada",failed:"Fallida",dry_run:"Simulación"} as Record<string,string>)[r.status]??r.status}</Badge>{r.is_mock&&<Badge tone="warn">MOCK</Badge>}</div>
              <p className="mt-1 text-xs text-muted"><span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{background:colorFor(p?.color_slot)}}/>{p?.display_name} · {fmtDateTime(r.created_at)}</p></div>
              <div className="text-right"><p className="text-lg font-semibold tabular">{r.notional!=null?fmtUsd(Number(r.notional)):`${fmtNum(Number(r.qty),4)} acc.`}</p><span className="text-xs text-accent">{r.decision?"Ver fundamento":"Ver detalle"}</span></div>
              <ChevronDown size={20} className="shrink-0 text-muted transition-transform group-open:rotate-180"/>
            </summary>
            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-bg/40 p-3 text-sm sm:grid-cols-4">
                <div><p className="text-xs text-muted">Cantidad ejecutada</p><p>{Number(r.filled_qty)>0?fmtNum(Number(r.filled_qty),4):"—"}</p></div>
                <div><p className="text-xs text-muted">Precio promedio</p><p>{fmtUsd(r.filled_avg_price==null?null:Number(r.filled_avg_price))}</p></div>
                <div><p className="text-xs text-muted">Slippage</p><p>{r.slippage_bps==null?"—":fmtNum(Number(r.slippage_bps),1)+" bps"}</p></div>
                <div><p className="text-xs text-muted">Ejecución</p><p>{r.broker}</p></div>
              </div>
              {r.error&&<p className="text-sm text-neg">{r.error}</p>}{r.note&&<p className="text-sm text-muted">{r.note}</p>}
              {r.decision?<DecisionDetails decision={r.decision}/>:<p className="text-sm text-muted">Sin tesis de IA asociada a esta orden.</p>}
            </div>
          </details>;
        })}
        {rows.length===0&&<Empty title="Sin órdenes con estos filtros"/>}
      </div>
    </>
  );
}
