"use client";
import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
type Target={symbol:string;weight:number};
const palette=["#7189b7","#4a9189","#a2acbc","#61728f","#94a4c4","#548caa"];
const usd=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(n);
export function RehearsalAllocation({targets,initial}:{targets:Target[];initial:number}){
 const [capital,setCapital]=useState(initial);
 const total=targets.reduce((a,x)=>a+x.weight,0);
 if(!targets.length||total>1||total<0)return null;
 const items=[...targets,{symbol:"Efectivo",weight:Math.max(0,1-total)}];
 return <div className="mt-5 rounded-2xl border border-border bg-bg/50 p-4 sm:p-5">
 <h3 className="flex items-center gap-2 text-base font-semibold"><SlidersHorizontal size={18} className="text-accent"/>Simulación de asignación</h3><p className="mt-1 text-sm text-muted">Estimación de exposición por activo según el capital seleccionado. No modifica la cartera ni genera órdenes.</p>
 <div className="mt-4 flex justify-between gap-2"><label htmlFor="virtual-capital" className="text-sm text-muted">Capital simulado</label><strong className="tabular">{usd(capital)}</strong></div>
 <input id="virtual-capital" className="mt-2 h-8 w-full cursor-pointer accent-accent" type="range" min={1000} max={50000} step={500} value={capital} onChange={e=>setCapital(Number(e.target.value))}/>
 <div className="mt-3 flex h-5 overflow-hidden rounded-lg bg-panel-2" aria-hidden>{items.map((x,i)=><div key={x.symbol} style={{width:(x.weight*100)+"%",background:x.symbol==="Efectivo"?"#525766":palette[i%palette.length]}}/>)}</div>
 <div className="mt-4 grid gap-2 sm:grid-cols-2">{items.map((x,i)=><div key={x.symbol} className="flex items-center justify-between gap-3 rounded-xl bg-panel-2 p-3 text-sm"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{background:x.symbol==="Efectivo"?"#525766":palette[i%palette.length]}}/>{x.symbol} <span className="text-muted">{(x.weight*100).toFixed(0)}%</span></span><strong className="tabular">{usd(capital*x.weight)}</strong></div>)}</div>
 <button onClick={()=>setCapital(initial)} className="mt-4 min-h-11 rounded-xl border border-border px-4 text-sm font-medium text-muted hover:text-fg">Restablecer</button></div>;
}
