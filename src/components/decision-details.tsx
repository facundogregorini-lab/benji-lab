import { fmtPct,fmtUsd,UNC_LABEL } from "@/lib/format";
export type DecisionDetail = {
 thesis:string|null; target_weight:number|string|null; conviction:number|string|null; uncertainty:string|null;
 horizon:string|null; intrinsic_value_low:number|string|null; intrinsic_value_high:number|string|null;
 valuation_method:string|null; risks:string[]|{risks?:string[];opportunity_cost?:string}|null; invalidation_conditions:string[]|null; sources:string[]|null;
 opportunity_cost?:string|null; approved?:boolean|null;
};
const num=(n:number|string|null|undefined)=>n==null?null:Number(n);
const HORIZON:Record<string,string>={"3-6m":"3–6 meses","6-12m":"6–12 meses","1-3y":"1–3 años","3y+":"Más de 3 años"};
export function DecisionDetails({decision:d}:{decision:DecisionDetail}){
 const risks=Array.isArray(d.risks)?d.risks:d.risks?.risks??[];
 const opportunity=d.opportunity_cost??(!Array.isArray(d.risks)?d.risks?.opportunity_cost:null);
 return <div className="space-y-4 border-t border-border pt-4 text-sm leading-relaxed">
 <div><h4 className="font-semibold text-fg">Tesis de inversión</h4><p className="mt-1 whitespace-pre-wrap text-muted">{d.thesis??"Sin tesis registrada."}</p></div>
 <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
 {[[ "Peso objetivo",fmtPct(num(d.target_weight),1,false)],["Convicción del modelo",fmtPct(num(d.conviction),0,false)],["Incertidumbre",d.uncertainty?UNC_LABEL[d.uncertainty]??d.uncertainty:"—"],["Horizonte",d.horizon?HORIZON[d.horizon]??d.horizon:"—"]].map(([k,v])=><div key={k} className="min-w-0 rounded-xl bg-panel-2 p-3"><p className="text-xs text-muted">{k}</p><p className="mt-1 font-semibold tabular">{v}</p></div>)}
 </div>
 {(d.intrinsic_value_low!=null||d.intrinsic_value_high!=null||d.valuation_method)&&<div><h4 className="font-semibold">Valoración estimada por el modelo</h4><p className="mt-1 font-medium tabular">{fmtUsd(num(d.intrinsic_value_low))} – {fmtUsd(num(d.intrinsic_value_high))} / acción</p><p className="mt-1 text-muted">{d.valuation_method}</p></div>}
 {opportunity&&<div><h4 className="font-semibold">Alternativas y costo de oportunidad</h4><p className="mt-1 text-muted">{opportunity}</p></div>}
 {!!risks.length&&<div><h4 className="font-semibold">Principales riesgos</h4><ul className="mt-1 list-disc space-y-1 pl-5 text-muted">{risks.map((r,i)=><li key={i}>{r}</li>)}</ul></div>}
 {!!d.invalidation_conditions?.length&&<div><h4 className="font-semibold">Condiciones que invalidarían la tesis</h4><ul className="mt-1 list-disc space-y-1 pl-5 text-muted">{d.invalidation_conditions.map((r,i)=><li key={i}>{r}</li>)}</ul></div>}
 {!!d.sources?.length&&<div><h4 className="font-semibold">Referencias declaradas por el modelo</h4><ul className="mt-2 space-y-1 text-xs text-muted">{d.sources.map((s,i)=><li key={i} className="break-all">{s}</li>)}</ul></div>}
 {d.approved!=null&&<p className={d.approved?"text-pos":"text-warn"}>{d.approved?"Aprobada por el motor de riesgo":"No aprobada por el motor de riesgo"}</p>}
 <p className="text-xs text-muted">Justificación registrada al emitir la decisión. Convicción y valoración son estimaciones del modelo, no probabilidades calibradas ni garantías.</p>
 </div>;
}
