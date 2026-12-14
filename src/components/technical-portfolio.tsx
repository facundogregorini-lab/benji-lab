import Link from "next/link";
import {sql} from "@/lib/db";
import {Card,CardHeader,CardBody,Stat,Empty} from "@/components/ui";
import {fmtUsd,fmtPct,fmtNum,fmtDateTime,tone} from "@/lib/format";
import {summarize,maxDrawdown} from "@/lib/metrics/performance";
import {env} from "@/lib/env";
import {signedFillAccounting,type PaperFill} from "@/lib/technical/long-short";
import type {loadTechnicalOverview} from "@/lib/dashboard/technical-overview";
type Technical=Awaited<ReturnType<typeof loadTechnicalOverview>>[number];
type Fill=PaperFill&{id:string;filled_at:string};
export async function TechnicalPortfolio({agent:t,benchmark}:{agent:Technical;benchmark?:Technical}){
 const fills=await sql()<Fill[]>`select id,side,filled_at::text,price::float8,shares::float8,fee::float8 from public.technical_paper_fills where strategy=${t.strategy} order by filled_at,id`;
 let qty=0,basis=0,realized=0;
 const labels=new Map<string,string>();
 for(const f of fills){const a=signedFillAccounting(qty,basis,f);qty=a.qty;basis=a.basis;realized+=a.realized;labels.set(f.id,a.label);}
 const shares=Number(t.shares),cash=Number(t.cash),mark=t.mark_price==null?null:Number(t.mark_price);
 const consistent=Math.abs(qty-shares)<1e-6;
 const unrealized=consistent?(shares===0?0:mark==null?null:shares*mark-basis):null;
 const bmMap=new Map((benchmark?.points??[]).map(p=>[p.date,p.index*benchmark!.capital]));
 const points=t.points.map(p=>({date:p.date,value:p.index*t.capital}));const aligned=points.filter(p=>bmMap.has(p.date));
 const sm=summarize(aligned,aligned.map(p=>({date:p.date,value:bmMap.get(p.date)!})),env().RISK_FREE_RATE_ANNUAL);
 const lastDate=aligned.at(-1)?.date;const benchmarkReturn=aligned.length>=2?sm.benchmarkCumulativeReturn:null;
 return <div className="space-y-4">
 <Card className="grid grid-cols-2 gap-y-2 md:grid-cols-4"><Stat label="Valor total" value={fmtUsd(t.value)} sub={`Caja ${fmtUsd(cash)}${shares<0?" (incluye venta corta)":" ("+fmtPct(t.value>0?cash/t.value:null,1,false)+")"}`}/><Stat label="Retorno acumulado" value={fmtPct(t.returnPct)} tone={tone(t.returnPct)} sub={t.last_mark_at?"Desde el capital inicial":"Sin primera valuación"}/><Stat label="P&L no realizado" value={fmtUsd(unrealized)} sub={"Realizado "+fmtUsd(consistent?realized:null)} tone={tone(unrealized)}/><Stat label="Máximo drawdown" value={fmtPct(points.length>1?maxDrawdown(points).mdd:null)} sub="Valuaciones diarias registradas"/></Card>
 <Card><CardHeader title="Riesgo y benchmark" description="Comparación con SPY paper, retorno de precio sin dividendos. Sólo fechas coincidentes."/><div className="grid grid-cols-2 md:grid-cols-5">{[{label:"SPY · misma ventana",value:fmtPct(benchmarkReturn),sub:lastDate??"Sin fechas comparables"},{label:"Alpha anual",m:sm.alphaAnnualized,pct:true},{label:"Beta",m:sm.beta},{label:"Volatilidad anual",m:sm.annualizedVolatility,pct:true},{label:"Sharpe",m:sm.sharpe}].map(m=>"m" in m&&m.m?<Stat key={m.label} label={m.label} value={m.m.reliability==="insufficient"?"—":m.pct?fmtPct(m.m.value):fmtNum(m.m.value)} sub={(m.m.reliability==="insufficient"?"Datos insuficientes":m.m.reliability==="preliminary"?"Preliminar":"Muestra")+" · n="+m.m.n}/>:<Stat key={m.label} label={m.label} value={m.value??"—"} sub={m.sub}/>)}</div></Card>
 <Card><CardHeader title={shares>0?"Posición larga · SPY":shares<0?"Posición corta · SPY":"Posiciones (0)"} description={t.last_mark_at?"Última valuación: "+fmtDateTime(t.last_mark_at):"Capital virtual inicial · primera valuación pendiente"}/><CardBody>{shares!==0?<div className="grid grid-cols-2 gap-3 sm:grid-cols-4"><div><p className="text-xs text-muted">Cantidad</p><strong>{fmtNum(shares,4)}</strong></div><div><p className="text-xs text-muted">Precio de referencia</p><strong>{fmtUsd(mark)}</strong></div><div><p className="text-xs text-muted">Costo promedio (con costos)</p><strong>{fmtUsd(consistent&&qty!==0?basis/qty:null)}</strong></div><div><p className="text-xs text-muted">Peso</p><strong>{fmtPct(mark!=null&&t.value>0?shares*mark/t.value:null,1,false)}</strong></div></div>:<Empty title="100% en efectivo"/>}{!consistent&&<p className="mt-2 text-xs text-warn">El saldo y el historial de fills no coinciden; P&L y costo medio no disponibles.</p>}</CardBody></Card>
 <Card><CardHeader title="Operaciones paper" description="Fills internos confirmados, no señales de compra o venta."/><CardBody>{fills.length?fills.slice(-20).reverse().map(f=><div key={f.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-3 last:border-0"><div><strong className="text-sm">{labels.get(f.id)??(f.side==="buy"?"Compra":"Venta")} · SPY</strong><p className="text-xs text-muted">{fmtDateTime(f.filled_at)} · {fmtNum(f.shares,4)} participaciones</p></div><div className="text-right"><strong className="text-sm">{fmtUsd(f.price)}</strong><p className="text-xs text-muted">Costo {fmtUsd(f.fee)}</p></div></div>):<p className="text-sm text-muted">Todavía no se ejecutaron operaciones.</p>}</CardBody></Card>
 <Link href={"/intelligence?p=tech-"+encodeURIComponent(t.strategy)} className="block text-sm text-accent">Ver análisis y decisiones del agente ↗</Link></div>;
}
