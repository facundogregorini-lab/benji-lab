import "server-only";
import {alpacaData} from "@/lib/integrations/alpaca/client";
import {tradingDays} from "@/lib/calendar/market";
import {addDays,nyDate,nyMinutes,parseHHMM} from "@/lib/calendar/time";
import {validBars,type Bar,type Frequency} from "./indicators";
type Response={bars:Bar[]|null;next_page_token:string|null};
async function fetchBars(timeframe:"1Day"|"15Min",start:string,end:string){
 let token:string|undefined;const all:Bar[]=[];
 for(let i=0;i<10;i++){
  const r=await alpacaData<Response>("/v2/stocks/SPY/bars",{timeframe,start,end,feed:"sip",adjustment:"all",limit:10000,sort:"asc",page_token:token});
  all.push(...(r.bars??[]));token=r.next_page_token??undefined;if(!token)return validBars(all);
 }
 throw Error("Historial incompleto: límite de paginación");
}
export async function dailyHistory(start:string,cutoff:Date){
 const days=await tradingDays(start,nyDate(cutoff));const session=new Map(days.map(d=>[d.date,d]));
 const bars=await fetchBars("1Day",start,cutoff.toISOString());
 const closed=bars.filter(b=>{const d=session.get(nyDate(new Date(b.t)));return !!d&&(d.date<nyDate(cutoff)||(d.date===nyDate(cutoff)&&nyMinutes(cutoff)>=parseHHMM(d.close)));});
 return closed.map(b=>({...b,t:nyDate(new Date(b.t))+"T00:00:00Z"}));
}
export async function technicalWindow(frequency:Frequency,now=new Date()){
 const cutoff=new Date(now.getTime()-16*60000),today=nyDate(now);
 const [session]=await tradingDays(today,today);
 if(!session)return null;
 const open=parseHHMM(session.open),close=parseHHMM(session.close),mins=nyMinutes(now);
 if(mins>close+65)return null;
 const duration=frequency==="hourly"?60:15;
 const slots=Math.floor((Math.min(mins-16,close)-open)/duration);
 const endMinutes=frequency==="daily"?close:open+slots*duration;
 if(frequency==="daily"?mins<close+16:slots<1)return null;
 const barEnd=new Date(now.getTime()-(mins-endMinutes)*60000-now.getSeconds()*1000-now.getMilliseconds()).toISOString();
 return {cutoff,today,session,barEnd,isFinal:frequency==="daily"||slots===Math.floor((close-open)/duration)};
}
export async function technicalHistory(frequency:Frequency,now=new Date()){
 const window=await technicalWindow(frequency,now);if(!window)return null;
 const {cutoff,today,barEnd}=window;
 const days=await tradingDays(addDays(today,-550),today);
 const daily=await dailyHistory(addDays(today,-550),cutoff);
 const lastDaily=daily.at(-1);if(!lastDaily||daily.length<200)throw Error("Historial diario insuficiente");
 if(frequency==="daily"){if(lastDaily.t.slice(0,10)!==today)throw Error("Cierre diario aún no disponible");return {daily,bars:daily,barEnd,feed:"SIP retrasado ≥15 min"};}
 const start=addDays(today,-100);
 const sessions=new Map(days.filter(d=>d.date>=start).map(d=>[d.date,d]));
 const raw=await fetchBars("15Min",start,cutoff.toISOString());
 const clean=raw.filter(b=>{const d=new Date(b.t),s=sessions.get(nyDate(d));if(!s)return false;const m=nyMinutes(d),o=parseHHMM(s.open),c=parseHHMM(s.close);return m>=o&&m+15<=c&&(m-o)%15===0&&d.getTime()+15*60000<=cutoff.getTime();});
 let bars=clean;
 if(frequency==="hourly"){
  const groups=new Map<string,Bar[]>();
  for(const b of clean){const d=new Date(b.t),date=nyDate(d),s=sessions.get(date)!,i=Math.floor((nyMinutes(d)-parseHHMM(s.open))/60),key=date+":"+i;const a=groups.get(key)??[];a.push(b);groups.set(key,a);}
  bars=[...groups.values()].filter(a=>a.length===4&&a.every((b,i)=>Date.parse(b.t)===Date.parse(a[0].t)+i*15*60000)).map(a=>({t:a[0].t,o:a[0].o,h:Math.max(...a.map(b=>b.h)),l:Math.min(...a.map(b=>b.l)),c:a[3].c,v:a.reduce((s,b)=>s+b.v,0)}));
 }
 const last=bars.at(-1);if(!last||bars.length<200||nyDate(new Date(last.t))!==today)return null;
 const end=new Date(Date.parse(last.t)+(frequency==="hourly"?60:15)*60000);
 if(end.toISOString()!==barEnd)throw Error("Última vela completa aún no disponible");
 const priorDay=days.filter(d=>d.date<today).at(-1)?.date;
 const actualDay=lastDaily.t.slice(0,10);
 if(actualDay!==today&&actualDay!==priorDay)throw Error("Contexto diario desactualizado");
 return {daily,bars,barEnd,feed:"SIP retrasado ≥15 min"};
}

/** Historical research only; caller validates complete regular sessions and latency. */
export async function intradayHistory(start:string,cutoff:Date){
 // Bound individual historical queries to avoid provider-specific page-size limits.
 // Adjacent windows meet at the same instant; validBars removes duplicate boundary bars.
 const from=Date.parse(start),end=cutoff.getTime(),step=14*86400000;
 if(!Number.isFinite(from)||!Number.isFinite(end)||end<=from||end-from>600*86400000)throw Error("Invalid historical window");
 const all:Bar[]=[];
 for(let t=from;t<end;t+=step){
  const next=Math.min(t+step,end);
  all.push(...await fetchBars("15Min",new Date(t).toISOString(),new Date(next).toISOString()));
 }
 return validBars(all);
}
