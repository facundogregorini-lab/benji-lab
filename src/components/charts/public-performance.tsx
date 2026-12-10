"use client";
import {useState} from "react";

export type PublicPoint={date:string;benji:number;spy:number};
const periods=[{id:"1M",label:"Último mes",months:1},{id:"3M",label:"Último trimestre",months:3},{id:"6M",label:"Últimos 6 meses",months:6},{id:"1A",label:"Último año",months:12},{id:"Todo",label:"Desde el inicio",months:0}] as const;
type Period=typeof periods[number]["id"];
const external=[
{name:"GPT / ChatGPT",values:{"1M":-0.30,"3M":-1.34,"6M":null,"1A":null,Todo:97.03}},
{name:"Grok",values:{"1M":-7.75,"3M":-25.24,"6M":null,"1A":null,Todo:15.87}},
{name:"Claude",values:{"1M":-0.41,"3M":-2.72,"6M":null,"1A":null,Todo:15.55}},
{name:"S&P 500",values:{"1M":-3.76,"3M":-5.18,"6M":null,"1A":7.07,Todo:11.4}},
{name:"AI Hedge Fund",values:{"1M":1.49,"3M":1.79,"6M":null,"1A":null,Todo:9.68}},
{name:"Gemini",values:{"1M":-5.33,"3M":-5.53,"6M":null,"1A":null,Todo:6.17}}
];
const dates:Record<Period,string>={"1M":"6 nov – 8 dic 2026","3M":"8 sep – 8 dic 2026","6M":"Período no publicado","1A":"8 dic 2025 – 8 dic 2026",Todo:"1 abr – 8 dic 2026"};
const fmt=(v:number|null)=>v==null?"—":(v>0?"+":"")+v.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})+"%";
const dateLabel=(s:string)=>new Date(s+"T00:00:00Z").toLocaleDateString("es-AR",{timeZone:"UTC",day:"numeric",month:"short",year:"numeric"});
export function PublicPerformance({points}:{points:PublicPoint[]}){
 const [source,setSource]=useState<"benji"|"external">(points.length>1?"benji":"external");
 const [period,setPeriod]=useState<Period>("Todo");
 const months=periods.find(p=>p.id===period)!.months;
 const latest=points.at(-1)?.date;
 const cutoff=latest?new Date(latest+"T00:00:00Z"):null;
 if(cutoff&&months){const day=cutoff.getUTCDate();cutoff.setUTCDate(1);cutoff.setUTCMonth(cutoff.getUTCMonth()-months);const end=new Date(Date.UTC(cutoff.getUTCFullYear(),cutoff.getUTCMonth()+1,0)).getUTCDate();cutoff.setUTCDate(Math.min(day,end));}
 const cutoffDate=cutoff?.toISOString().slice(0,10);
 const startIndex=months&&cutoffDate?points.reduce((idx,p,i)=>p.date<=cutoffDate?i:idx,-1):0;
 const rows=points.slice(Math.max(0,startIndex));
 const base=rows[0],last=rows.at(-1);
 const chart=base&&base.benji>0&&base.spy>0?rows.map(p=>({date:p.date,benji:(p.benji/base.benji-1)*100,spy:(p.spy/base.spy-1)*100})):[];
 const end=chart.at(-1);
 const low=Math.min(0,...chart.flatMap(p=>[p.benji,p.spy])),high=Math.max(0,...chart.flatMap(p=>[p.benji,p.spy]));
 const span=high-low||1;
 const y=(v:number)=>12+(high-v)/span*94;
 const line=(key:"benji"|"spy")=>chart.map((p,i)=>(i?"L":"M")+(8+i/Math.max(1,chart.length-1)*304)+" "+y(p[key])).join(" ");
 const items=external.map(r=>({name:r.name,value:r.values[period]})).sort((a,b)=>(b.value??-Infinity)-(a.value??-Infinity));
 const min=Math.min(0,...items.map(r=>r.value??0)),max=Math.max(0,...items.map(r=>r.value??0)),width=max-min||1,zero=-min/width*100;
 return <div className="mt-3 rounded-xl border border-border bg-panel p-4">
 <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">Rendimiento comparativo</p><select aria-label="Período del rendimiento" value={period} onChange={e=>setPeriod(e.target.value as Period)} className="min-h-10 rounded-lg border border-border-strong bg-panel-2 px-2 text-xs text-fg">{periods.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></div>
 <div role="group" aria-label="Origen de resultados" className="mt-3 flex gap-1 rounded-lg bg-panel-2 p-1 text-xs">{([{id:"benji",label:"Benji vs. SPY"},{id:"external",label:"Referencia externa"}] as const).map(s=><button key={s.id} type="button" aria-pressed={source===s.id} onClick={()=>setSource(s.id)} className={"flex-1 rounded-md px-2 py-2 "+(source===s.id?"bg-bg font-medium text-fg":"text-muted hover:text-fg")}>{s.label}</button>)}</div>
 {source==="benji"?<><p className="mt-3 text-[11px] text-muted">Resultados propios · paper trading</p>{chart.length>1&&base&&last&&end?<><div className="mt-3 grid grid-cols-2 gap-3"><div><p className="text-xs text-muted">Benji</p><p className="tabular text-xl font-semibold text-accent">{fmt(end.benji)}</p></div><div><p className="text-xs text-muted">S&P 500</p><p className="tabular text-xl font-semibold">{fmt(end.spy)}</p></div></div><svg viewBox="0 0 320 120" className="mt-4 w-full" role="img" aria-label={"Rendimiento acumulado Benji "+fmt(end.benji)+" versus SPY "+fmt(end.spy)}><path d={"M8 "+y(0)+" H312"} stroke="#454952" strokeDasharray="3 4" fill="none"/><path d={line("spy")} stroke="#9aa0ab" strokeDasharray="4 3" strokeWidth="1.7" fill="none"/><path d={line("benji")} stroke="#91a9d8" strokeWidth="2.3" fill="none"/></svg><p className="mt-2 text-[11px] text-muted">{dateLabel(base.date)} – {dateLabel(last.date)}{months&&startIndex<0?" · historial parcial":""}. Variación acumulada desde el primer cierre comparable del período.</p></>:<div className="mt-4 flex min-h-28 items-center justify-center rounded-lg border border-dashed border-border-strong p-4 text-center text-xs text-muted">Aún no hay suficientes cierres comparables. Los resultados aparecerán a medida que se registren.</div>}</>:<><p className="mt-3 text-[11px] text-muted">Autopilot / Rallies · {dates[period]}</p><div className="mt-3 space-y-2">{items.map(r=><div key={r.name} className="grid grid-cols-[84px_1fr_62px] items-center gap-2 text-xs"><span className="truncate" title={r.name}>{r.name}</span><div className="relative h-2.5 rounded bg-panel-2"><span className="absolute inset-y-0 w-px bg-muted/60" style={{left:zero+"%"}}/>{r.value!=null&&<span className="absolute inset-y-0 rounded-sm" style={{left:(Math.min(0,r.value)-min)/width*100+"%",width:Math.abs(r.value)/width*100+"%",background:r.name==="GPT / ChatGPT"?"#91a9d8":r.value<0?"#a06c73":"#81958d"}}/>}</div><span className="text-right tabular">{fmt(r.value)}</span></div>)}</div><p className="mt-3 text-[11px] leading-relaxed text-muted">Datos externos al 8/12/2026, no resultados de Benji. — = dato no publicado o historial insuficiente. <a href="https://start.joinautopilot.com/strategies/ai-portfolios" target="_blank" rel="noreferrer" className="text-accent underline">Fuente</a>.</p></>}
 </div>;
}
