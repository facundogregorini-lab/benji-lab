import {digest} from "./research-protocol";
export const SECTORS=["XLB","XLC","XLE","XLF","XLI","XLK","XLP","XLRE","XLU","XLV","XLY"] as const;
export const PANEL_SYMBOLS=["SPY",...SECTORS] as const;
export const PANEL_RANGE={start:"2019-01-01",end:"2026-12-10"} as const;
type Bar={t:string;o:number;h:number;l:number;c:number;v:number};
type Row={date:string;open:number;high:number;low:number;close:number;volume:number};
const ny=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});
export function normalizePanel(data:Record<string,Bar[]>,calendar:{date:string}[]){
 const dates=calendar.map(x=>x.date).filter(x=>x>=PANEL_RANGE.start&&x<=PANEL_RANGE.end).sort();
 if(dates.length<1500||dates.length>2200||dates[0]!=="2019-01-02"||dates.at(-1)!==PANEL_RANGE.end||new Set(dates).size!==dates.length)throw Error("Invalid panel calendar");
 const series:Record<string,Row[]>={};
 for(const symbol of PANEL_SYMBOLS){
  const rows=(data[symbol]??[]).map(b=>({date:ny.format(new Date(b.t)),open:b.o,high:b.h,low:b.l,close:b.c,volume:b.v})).filter(b=>b.date>=PANEL_RANGE.start&&b.date<=PANEL_RANGE.end).sort((a,b)=>a.date.localeCompare(b.date));
  if(rows.length!==dates.length||rows.some((r,i)=>r.date!==dates[i]||[r.open,r.high,r.low,r.close,r.volume].some(x=>!Number.isFinite(x)||x<=0)||r.high<Math.max(r.open,r.close,r.low)||r.low>Math.min(r.open,r.close,r.high)))throw Error("Incomplete or invalid panel: "+symbol);
  series[symbol]=rows;
 }
 const payload={protocol:"fixed-sector-etf-panel-v1",source:"alpaca:sip:daily:all+alpaca:calendar",dates,symbols:[...PANEL_SYMBOLS],series,classification:"exploratory" as const};
 return {id:digest(payload),...payload};
}
export type SectorPanel=ReturnType<typeof normalizePanel>;
