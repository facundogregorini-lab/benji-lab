import {indicators,technicalSignal,validBars,type Bar} from "./indicators";
import {nyDate,nyMinutes,parseHHMM,addDays} from "../calendar/time";
export type Session={date:string;open:string;close:string};
const mean=(a:number[])=>a.reduce((s,v)=>s+v,0)/a.length;
/** Historical proxy for John's hourly fixed rule. Hourly signal uses closed bars;
 * delayed data is available 16 minutes later, fill at first subsequent 15m open.
 * Daily structure uses only previous completed sessions. No AI or broker calls. */
export function hourlyBacktest(raw:Bar[],dailyRaw:Bar[],sessions:Session[],start:string,costBps=10){
 if(!Number.isFinite(costBps)||costBps<0||costBps>100)throw Error("Invalid cost");
 const daily=validBars(dailyRaw),byDate=new Map(sessions.map(s=>[s.date,s]));
 const bars=validBars(raw).filter(b=>{const d=new Date(b.t),s=byDate.get(nyDate(d));if(!s)return false;const m=nyMinutes(d),o=parseHHMM(s.open);return m>=o&&m+15<=parseHHMM(s.close)&&(m-o)%15===0;});
 const groups=new Map<string,Bar[]>();
 for(const b of bars){const d=new Date(b.t),date=nyDate(d),s=byDate.get(date)!;const k=date+":"+Math.floor((nyMinutes(d)-parseHHMM(s.open))/60);const a=groups.get(k)??[];a.push(b);groups.set(k,a);}
 const hourly=[...groups.values()].filter(a=>a.length===4&&a.every((b,i)=>Date.parse(b.t)===Date.parse(a[0].t)+i*900000)).map(a=>({t:a[0].t,o:a[0].o,h:Math.max(...a.map(b=>b.h)),l:Math.min(...a.map(b=>b.l)),c:a[3].c,v:a.reduce((s,b)=>s+b.v,0)}));
 const barDates=bars.map(b=>nyDate(new Date(b.t))),hourDates=hourly.map(b=>nyDate(new Date(b.t)));
 const first=barDates.findIndex(d=>d>=start);
 if(first<0||daily.filter(b=>b.t.slice(0,10)<start).length<200||hourly.filter(b=>nyDate(new Date(b.t))<start).length<200)throw Error("Insufficient causal warm-up");
 const lastDate=nyDate(new Date(bars.at(-1)!.t));
 const expected=sessions.filter(s=>s.date>=start&&s.date<=lastDate);
 if(expected.length<20)throw Error("Insufficient evaluation sessions");
 const counts=new Map<string,number>();for(const b of bars){const d=nyDate(new Date(b.t));counts.set(d,(counts.get(d)??0)+1);}
 for(const s of expected){if(counts.get(s.date)!==Math.floor((parseHHMM(s.close)-parseHHMM(s.open))/15))throw Error("Incomplete 15-minute session: "+s.date);}
 const create=()=>({cash:10000,qty:0,peak:10000,drawdown:0,trades:0,last:10000,returns:[] as number[]});
 const books={technical:create(),sma200:create(),spy:create()};
 const fee=costBps/10000;let cursor=0,windowStart=0,techTarget=0,baseline=0,day="";const previousEquity={technical:10000,sma200:10000,spy:10000};
 const points:{date:string;technical:number;sma200:number;spy:number}[]=[];
 let structural:ReturnType<typeof indicators>|undefined;
 for(let i=first;i<bars.length;i++){
  const b=bars[i],date=barDates[i],time=Date.parse(b.t);
  if(date!==day){day=date;const prior=daily.filter(x=>x.t.slice(0,10)<date);if(prior.length<200)throw Error("Missing previous daily history");structural=indicators(prior);baseline=structural.price>structural.sma200?1:0;}
  // Discard pre-evaluation signals; only use complete hours with an explicit latency.
  while(cursor<hourly.length&&Date.parse(hourly[cursor].t)+76*60000<=time){
   const hdate=hourDates[cursor];
   if(hdate>=start&&hdate===date&&cursor>=199&&structural){
    const windowDate=addDays(date,-100);while(windowStart<cursor&&hourDates[windowStart]<windowDate)windowStart++;
    const history=hourly.slice(windowStart,cursor+1);
    if(history.length>=200){const s=technicalSignal(indicators(history),structural);if(s==="buy")techTarget=1;if(s==="sell")techTarget=0;}
   }cursor++;
  }
  const targets={technical:techTarget,sma200:baseline,spy:1};
  const eod=i===bars.length-1||barDates[i+1]!==date;
  for(const key of ["technical","sma200","spy"] as const){
   const book=books[key],target=targets[key];
   if(target===1&&book.qty===0){book.qty=book.cash/(b.o*(1+fee));book.cash=0;book.trades++;}
   if(target===0&&book.qty>0){book.cash=book.qty*b.o*(1-fee);book.qty=0;book.trades++;}
   const value=book.cash+book.qty*b.c;book.peak=Math.max(book.peak,value);book.drawdown=Math.max(book.drawdown,1-value/book.peak);book.last=value;
   if(eod){book.returns.push(value/previousEquity[key]-1);previousEquity[key]=value;}
  }
  if(eod)points.push({date,technical:books.technical.last,sma200:books.sma200.last,spy:books.spy.last});
 }
 const metrics=Object.fromEntries(Object.entries(books).map(([k,b])=>{const avg=mean(b.returns),sd=Math.sqrt(mean(b.returns.map(v=>(v-avg)**2)));return [k,{returnPct:(b.last/10000-1)*100,maxDrawdownPct:b.drawdown*100,sharpe:sd>0?avg/sd*Math.sqrt(252):null,transactions:b.trades}];}));
 return {methodology:"john-hourly-fixed-v1",start:points[0].date,end:points.at(-1)!.date,costBps,metrics,points,sessions:points.length,source:"Alpaca SIP / adjusted 15Min + daily",limitations:["Fixed rule proxy, not retrospective LLM decisions.","Regular sessions only; 16-minute availability delay; fills at next eligible 15-minute open, 10 bps each side, positions may remain overnight.","Daily Sharpe; drawdown marked every 15 minutes; cash yield zero.","No historical bid/ask or actual fills; no alpha claim."]};
}
