import {Card,CardHeader,CardBody} from "@/components/ui";
import {researchSql} from "@/lib/db/research";
import {neonInfrastructure} from "@/lib/infra/neon-usage";
import {PRODUCTION_PROJECT_ID,RESEARCH_PROJECT_ID} from "@/lib/db/research-policy";
type Metric={returnPct:number;drawdownPct:number;sharpe:number|null;sessions:number};
type Quant={protocol:string;observations:number;folds:number;meanRankIC:number|null;rankICSessions:number;base10bpsPerSide:Record<string,Metric>;stress25bpsPerSide:Record<string,Metric>;parquetBytes:number};
const f=(v:number)=>v.toFixed(2)+"%";
async function loadCloudResearch(){
 try{
  const db=await researchSql();
  const [[c],[q],prod,research]=await Promise.all([
   db<{jobs:number;failed:number;families:number;panels:number;archives:number;shadows:number;pairs:number}[]>`select (select count(*)::int from research.lab_jobs where status='completed') jobs,(select count(*)::int from research.lab_jobs where status='failed') failed,(select count(*)::int from research.lab_families) families,(select count(*)::int from research.lab_panel_archives) panels,(select count(*)::int from research.lab_direct_archives) archives,(select count(*)::int from research.lab_shadow) shadows,(select count(*)::int from research.lab_paired_shadow) pairs`,
   db<{result:Quant}[]>`select result from research.lab_quant_diagnostics where protocol='benji-qlib-sector-ridge-walkforward-v1' order by created_at desc limit 1`,
   neonInfrastructure(PRODUCTION_PROJECT_ID),neonInfrastructure(RESEARCH_PROJECT_ID)]);
  return {c,r:q?.result,prod,research};
 }catch{return null;}
}
export async function CloudResearchPanel(){
 const state=await loadCloudResearch();
 if(!state)return <Card><CardHeader title="Benji Research · Cloud"/><CardBody><p className="text-sm text-muted">Estado aislado no verificable. No se usa la base de producción como alternativa.</p></CardBody></Card>;
 const {c,r,prod,research}=state;
 return <Card><CardHeader title="Benji Research · Cloud" description="Investigación experimental aislada, sin órdenes ni datos históricos de producción."/><CardBody className="space-y-4">
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[["Experimentos",c.jobs],["Familias",c.families],["Archivos base",c.archives+c.panels],["Pares paper",c.pairs]].map(([label,value])=><div key={String(label)} className="rounded-lg bg-panel-2 p-3"><p className="text-xs text-muted">{label}</p><strong>{value}</strong></div>)}</div>
    <p className="text-sm">Sol/Astra: {prod.allowHistorical&&research.allowHistorical?"Cuotas compatibles; requiere habilitación y admisión de presupuesto":"Bloqueado por cuota de infraestructura"}. Fallos de experimentos: {c.failed}. Candidatos registrados: {c.shadows}.</p>
    {r&&<div className="rounded-lg border border-border p-3"><p className="font-semibold text-sm">Qlib · panel sectorial real</p><p className="text-xs text-muted">{r.observations.toLocaleString("es-AR")} observaciones · {r.folds} ventanas walk-forward · IC medio {r.meanRankIC?.toFixed(4)??"N/D"} · {r.rankICSessions} sesiones</p><div className="mt-3 grid grid-cols-3 gap-2 text-xs">{[["Ridge top 3","ridgeTop3"],["Sectores iguales","equalSector"],["SPY intradía","spyIntraday"]].map(([name,key])=><div key={key}><p className="text-muted">{name}</p><strong>{f(r.base10bpsPerSide[key].returnPct)}</strong><p className="text-muted">Estrés {f(r.stress25bpsPerSide[key].returnPct)}</p></div>)}</div><p className="mt-2 text-xs text-muted">Costos ilustrativos de 10/25 bps por lado; no es rendimiento paper ni comparativa con SPY buy-and-hold. Universo fijo, no composición histórica del S&P 500.</p></div>}
    <p className="text-xs text-muted">Ninguna promoción automática. La comparación paper requiere 252 sesiones futuras, versiones congeladas, riesgo y ejecución equivalentes, y costos completos.</p>
  </CardBody></Card>;
}
