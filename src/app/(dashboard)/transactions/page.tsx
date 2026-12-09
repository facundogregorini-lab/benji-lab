import { requireAdmin } from "@/lib/auth/server";
import { sql } from "@/lib/db";
import { getCurrentExperiment, getParticipants } from "@/lib/data/repo";
import { colorFor } from "@/lib/dashboard/competition";
import { Badge, Button, Card, Empty, Input, Label, PageHeader, Select, Table, Td, Th } from "@/components/ui";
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
    slippage_bps: number | null; reference_price: number | null; error: string | null; note: string | null; is_mock: boolean; thesis: string | null;
  }[]>`
    select o.id, o.created_at, o.participant_id, o.symbol, o.side, o.notional, o.qty, o.status, o.broker, o.origin, o.filled_qty, o.filled_avg_price,
      o.filled_at, o.slippage_bps, o.reference_price, o.error, o.note, o.is_mock, d.thesis
    from orders o left join decisions d on d.id = o.decision_id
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
      <PageHeader title="Transacciones" description="Todas las órdenes (paper y dry-run). Las ejecutadas se registran en el libro con su precio real de Alpaca paper." />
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
      <Card>
        <div className="overflow-x-auto">
          <Table>
            <thead>
              <tr>
                <Th>Fecha</Th>
                <Th>Participante</Th>
                <Th>Activo</Th>
                <Th>Lado</Th>
                <Th className="text-right">Pedido</Th>
                <Th className="text-right">Ejecutado</Th>
                <Th className="text-right">Precio prom.</Th>
                <Th className="text-right">Slippage</Th>
                <Th>Estado</Th>
                <Th>Motivo</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const p = byId.get(r.participant_id);
                return (
                  <tr key={r.id} className="align-top">
                    <Td className="whitespace-nowrap">{fmtDateTime(r.created_at)}</Td>
                    <Td className="whitespace-nowrap">
                      <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: colorFor(p?.color_slot) }} />
                      {p?.display_name}
                    </Td>
                    <Td className="font-medium">{r.symbol}</Td>
                    <Td>{r.side === "buy" ? "Compra" : "Venta"}</Td>
                    <Td className="tabular text-right">{r.notional != null ? fmtUsd(r.notional) : `${fmtNum(r.qty, 4)} acc.`}</Td>
                    <Td className="tabular text-right">{r.filled_qty > 0 ? fmtNum(r.filled_qty, 4) : "—"}</Td>
                    <Td className="tabular text-right">{fmtUsd(r.filled_avg_price)}</Td>
                    <Td className="tabular text-right">{r.slippage_bps != null ? `${fmtNum(r.slippage_bps, 1)} bps` : "—"}</Td>
                    <Td>
                      <Badge tone={r.status === "filled" ? "pos" : ["rejected", "failed"].includes(r.status) ? "neg" : "neutral"}>{r.status}</Badge>
                      {r.origin === "manual" && <Badge className="ml-1">manual</Badge>}
                      {r.is_mock && <Badge tone="warn" className="ml-1">MOCK</Badge>}
                    </Td>
                    <Td className="max-w-sm text-[12px] text-muted">
                      <div className="line-clamp-2">{r.error ?? r.note ?? r.thesis}</div>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
          {rows.length === 0 && <Empty title="Sin órdenes con estos filtros" />}
        </div>
      </Card>
    </>
  );
}
