"use client";
import {useState} from "react";
import {Line,LineChart,CartesianGrid,ResponsiveContainer,Tooltip,XAxis,YAxis,ReferenceLine} from "recharts";
import type {PublicPoint} from "@/lib/dashboard/public-history";
const ranges=[{id:"1M",months:1},{id:"3M",months:3},{id:"6M",months:6},{id:"1A",months:12},{id:"Todo",months:0}] as const;
type Range=typeof ranges[number]["id"];
const pct=(n:number|null|undefined)=>n==null||!Number.isFinite(n)?"—":(n>0?"+":"")+n.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})+"%";
const day=(s:string)=>new Date(s+"T00:00:00Z").toLocaleDateString("es-AR",{timeZone:"UTC",day:"numeric",month:"short"});
export function PublicPerformance({points,startDate=null}:{points:PublicPoint[];startDate?:string|null}){
 const [range,setRange]=useState<Range>("3M");
 const months=ranges.find(r=>r.id===range)!.months;
 const last=points.at(-1)?.date;
 const cutoff=last?new Date(last+"T00:00:00Z"):null;
 if(cutoff&&months){const d=cutoff.getUTCDate();cutoff.setUTCDate(1);cutoff.setUTCMonth(cutoff.getUTCMonth()-months);cutoff.setUTCDate(Math.min(d,new Date(Date.UTC(cutoff.getUTCFullYear(),cutoff.getUTCMonth()+1,0)).getUTCDate()));}
 const bound=cutoff?.toISOString().slice(0,10);
 const from=months&&bound?points.reduce((idx,p,i)=>p.date<=bound?i:idx,-1):0;
 const window=points.slice(Math.max(0,from));
 const actual=window.filter(p=>p.benji!=null&&p.benji>0&&p.spy!=null&&p.spy>0);
 const compare=actual.length>=2;
 const rows=compare?actual:window;
 const base=rows[0],end=rows.at(-1);
 const chart=base?.spy?rows.map(p=>({date:p.date,spy:p.spy==null?null:(p.spy/base.spy!-1)*100,astra:compare&&p.benji!=null&&base.benji?(p.benji/base.benji-1)*100:null})):[];
 const latest=chart.at(-1);
 return <div className="mt-4 rounded-xl border border-border bg-panel p-4 sm:p-5">
 <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">Rendimiento acumulado</p><span className="text-[11px] text-muted">Datos registrados · Paper trading</span></div>
 <div className="mt-4 grid grid-cols-2 gap-3"><div><p className="text-xs text-accent">Astra Fundamental</p><p className="mt-1 text-2xl font-semibold tabular text-accent">{pct(latest?.astra)}</p></div><div><p className="text-xs text-muted">S&amp;P 500 · SPY</p><p className="mt-1 text-2xl font-semibold tabular">{pct(latest?.spy)}</p></div></div>
 {compare&&latest?.astra!=null&&latest.spy!=null&&<p className="mt-2 text-xs text-muted">Diferencia vs. SPY: <strong className={latest.astra>=latest.spy?"text-pos":"text-neg"}>{(latest.astra-latest.spy>0?"+":"")+(latest.astra-latest.spy).toFixed(2)} pp</strong></p>}
 <div role="group" aria-label="Período" className="mt-4 flex flex-wrap gap-1">{ranges.map(r=><button key={r.id} type="button" aria-pressed={r.id===range} onClick={()=>setRange(r.id)} className={"rounded-lg border px-3 py-2 text-xs "+(r.id===range?"border-accent/40 bg-accent/15 text-accent":"border-border text-muted hover:text-fg")}>{r.id}</button>)}</div>
 {chart.length>1?<div className="mt-4 h-[245px] w-full"><ResponsiveContainer width="100%" height="100%"><LineChart data={chart} margin={{top:8,right:8,bottom:0,left:0}}><CartesianGrid stroke="#292c33" vertical={false}/><XAxis dataKey="date" tickFormatter={day} tick={{fontSize:10,fill:"#969ba6"}} minTickGap={25} axisLine={false} tickLine={false}/><YAxis tickFormatter={(v:number)=>v.toFixed(0)+"%"} tick={{fontSize:10,fill:"#969ba6"}} width={42} axisLine={false} tickLine={false}/><ReferenceLine y={0} stroke="#424650"/><Tooltip labelFormatter={v=>day(String(v))} formatter={v=>pct(typeof v==="number"?v:null)} contentStyle={{background:"#15171b",border:"1px solid #343842",borderRadius:10,color:"#fff"}}/><Line name="S&P 500" dataKey="spy" stroke="#9aa0ab" strokeWidth={2} dot={false} isAnimationActive={false}/>{compare&&<Line name="Astra Fundamental" dataKey="astra" stroke="#91a9d8" strokeWidth={3} dot={false} isAnimationActive={false}/>}</LineChart></ResponsiveContainer></div>:<p className="py-10 text-center text-sm text-muted">Historial aún no disponible.</p>}
 <div className="mt-3 flex flex-wrap gap-4 text-xs"><span className="text-accent">● Astra Fundamental</span><span className="text-muted">● SPY</span></div>
 <p className="mt-3 text-[11px] leading-relaxed text-muted">{compare&&base&&end?"Ventana común de cierres: "+day(base.date)+" – "+day(end.date)+". Retorno desde el primer cierre comparable.":("Histórico real de SPY"+(startDate?". Inicio oficial de Astra: "+day(startDate)+".":".")+" La línea de Astra aparecerá con suficientes cierres oficiales; no hay rentabilidad propia previa.")} Los períodos pueden ser parciales. Fuente: cierres paper de Benji y precios ajustados de Alpaca.</p>
 </div>;
}
