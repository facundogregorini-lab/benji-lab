import type {Bar,Features} from "@/lib/technical/indicators";
import {fmtUsd,fmtNum} from "@/lib/format";
export function TechnicalEvidenceChart({bars,features,frequency}:{bars:Bar[];features:Features;frequency:string}){
 const valid=bars.filter(b=>[b.o,b.h,b.l,b.c,b.v].every(Number.isFinite)&&b.h>=b.l).slice(-40);
 if(!valid.length)return <p className="text-sm text-muted">Sin velas registradas para esta decisión.</p>;
 const w=360,h=192,l=8,r=55,top=12,bottom=138,plot=w-l-r,step=plot/valid.length;
 const rawLo=Math.min(...valid.map(b=>b.l)),rawHi=Math.max(...valid.map(b=>b.h)),pad=Math.max((rawHi-rawLo)*.08,rawHi*.001);
 const lo=rawLo-pad,hi=rawHi+pad;
 const y=(v:number)=>top+(hi-v)/(hi-lo)*(bottom-top);
 const x=(i:number)=>l+step*(i+.5),volMax=Math.max(1,...valid.map(b=>b.v));
 const levels=[{v:features.support20,label:"Soporte",color:"#00a888"},{v:features.resistance20,label:"Resist.",color:"#e76624"},...features.fibonacci.levels.map(f=>({v:f.price,label:"Fib "+(f.ratio*100).toFixed(1)+"%",color:"#858591"}))].filter(a=>Number.isFinite(a.v)&&a.v>=lo&&a.v<=hi);
 const sma=[{v:features.sma20,label:"SMA 20",color:"#d28e05"},{v:features.sma50,label:"SMA 50",color:"#b47ce1"},{v:features.sma200,label:"SMA 200",color:"#338ced"}].filter(a=>Number.isFinite(a.v)&&a.v>=lo&&a.v<=hi);
 const channel=features.channel,ci=Math.max(0,valid.length-20),span=valid.length-1-ci;
 const date=(t:string)=>frequency==="daily"?t.slice(5,10):new Date(t).toLocaleString("es-AR",{timeZone:"America/New_York",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false});
 return <div className="rounded-xl border border-border bg-bg/40 p-2 sm:p-4"><div className="flex items-baseline justify-between gap-2 px-1"><div><p className="text-sm font-semibold">SPY · {frequency==="daily"?"Diario":frequency==="hourly"?"1 hora":"15 min"}</p><p className="text-xs text-muted">Velas usadas en la evaluación</p></div><strong className="text-lg tabular">{fmtUsd(features.price)}</strong></div><svg role="img" aria-label="Velas OHLC reales con volumen, niveles técnicos y canal de regresión" viewBox={`0 0 ${w} ${h}`} className="mt-2 w-full overflow-hidden"><defs><clipPath id={"clip-"+frequency+"-"+valid[0].t.replace(/[^0-9]/g,"")}><rect x={l} y={top} width={plot} height={bottom-top}/></clipPath></defs>
 {[0,1,2,3,4].map(i=>{const v=lo+(hi-lo)*i/4;return <g key={i}><line x1={l} x2={w-r} y1={y(v)} y2={y(v)} stroke="currentColor" opacity=".1"/><text x={w-r+4} y={y(v)+3} fontSize="8" fill="currentColor" opacity=".65">{v.toFixed(1)}</text></g>})}
 <g clipPath={`url(#clip-${frequency}-${valid[0].t.replace(/[^0-9]/g,"")})`}>
 {levels.map(a=><line key={a.label} x1={l} x2={w-r} y1={y(a.v)} y2={y(a.v)} stroke={a.color} strokeWidth={.85} strokeDasharray="3 3" opacity=".7"/>)}
 {sma.map(a=><line key={a.label} x1={l} x2={w-r} y1={y(a.v)} y2={y(a.v)} stroke={a.color} strokeWidth={1} strokeDasharray="6 3"/>)}
 {[channel.upper,channel.lower].map((v,i)=><line key={i} x1={x(ci)} x2={x(valid.length-1)} y1={y(v-channel.slope*span)} y2={y(v)} stroke="#819bc7" strokeDasharray="5 3" strokeWidth="1"/>)}
 {valid.map((b,i)=>{const c=b.c>=b.o?"#00a888":"#e76664";return <g key={b.t}><line x1={x(i)} x2={x(i)} y1={y(b.h)} y2={y(b.l)} stroke={c} strokeWidth={1}/><rect x={x(i)-step*.31} y={Math.min(y(b.o),y(b.c))} width={Math.max(1,step*.62)} height={Math.max(1,Math.abs(y(b.o)-y(b.c)))} rx=".5" fill={c}/></g>})}
 </g>{valid.map((b,i)=><rect key={b.t} x={x(i)-step*.31} y={169-24*b.v/volMax} width={Math.max(1,step*.62)} height={24*b.v/volMax} fill={b.c>=b.o?"#00a888":"#e76664"} opacity=".45"/>)}
 <text x={l} y="184" fontSize="8" fill="currentColor" opacity=".65">{date(valid[0].t)}</text><text x={w-r} y="184" textAnchor="end" fontSize="8" fill="currentColor" opacity=".65">{date(valid.at(-1)!.t)}</text></svg>
 <div className="flex flex-wrap gap-x-3 gap-y-1 px-1 text-[10px] text-muted"><span style={{color:"#00a888"}}>┄ Soporte</span><span style={{color:"#e76624"}}>┄ Resistencia</span><span style={{color:"#819bc7"}}>┄ Canal</span><span>┄ Fibonacci</span><span style={{color:"#d28e05"}}>┄ SMA 20</span><span style={{color:"#b47ce1"}}>┄ SMA 50</span><span style={{color:"#338ced"}}>┄ SMA 200</span></div>
 <p className="mt-2 px-1 text-[10px] text-muted">SMA: nivel al último cierre, no serie histórica. Se muestran niveles dentro de la escala del gráfico.</p>
 <div className="mt-3 grid grid-cols-3 gap-1.5">{[["RSI 14",fmtNum(features.rsi14)],["ATR 14",fmtUsd(features.atr14)],["Vol. relativo",fmtNum(features.volumeRatio)+"×"],["Soporte",fmtUsd(features.support20)],["Resistencia",fmtUsd(features.resistance20)],["MACD hist.",fmtNum(features.macdHistogram)]].map(([k,v])=><div key={k} className="rounded-lg bg-panel-2 p-2"><p className="text-[10px] text-muted">{k}</p><p className="text-xs font-medium tabular">{v}</p></div>)}</div>
 <details className="mt-2 px-1 text-xs text-muted"><summary className="cursor-pointer py-2">Medias móviles, momentum y Fibonacci</summary><div className="grid grid-cols-2 gap-1">{[["SMA 20",features.sma20],["SMA 50",features.sma50],["SMA 200",features.sma200],["Canal superior",channel.upper],["Canal inferior",channel.lower],...features.fibonacci.levels.map(f=>["Fib "+(f.ratio*100).toFixed(1)+"%",f.price] as [string,number])].map(([k,v])=><p key={k}>{k}: {fmtUsd(Number(v))}</p>)}</div><p className="mt-2">Momentum 20/63/126/252 velas: {[features.momentum20,features.momentum63,features.momentum126,features.momentum252].map(v=>v==null?"—":(v*100).toFixed(2)+"%").join(" · ")}</p></details></div>;
}
