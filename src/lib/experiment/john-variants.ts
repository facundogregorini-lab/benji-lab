import {indicators,technicalSignal,validBars,type Bar,type Features} from "../technical/indicators";
type Variant={id:string;description:string;signal:(f:Features)=>"buy"|"sell"|"hold"};
const variants:Variant[]=[
 {id:"original",description:"Existing six-condition entry and three-condition exit",signal:f=>technicalSignal(f,f)},
 {id:"no-volume",description:"Remove only the volume gate; original exits",signal:f=>f.price<f.sma200||f.breakdown||f.price<f.sma50?"sell":f.price>f.sma200&&f.sma50>f.sma200&&f.breakout&&f.price>f.sma50&&f.macdHistogram>0?"buy":"hold"},
 {id:"trend-macd",description:"Price and SMA50 above SMA200; positive MACD; original exits",signal:f=>f.price<f.sma200||f.breakdown||f.price<f.sma50?"sell":f.price>f.sma200&&f.sma50>f.sma200&&f.price>f.sma50&&f.macdHistogram>0?"buy":"hold"},
 {id:"trend-hysteresis",description:"Enter above SMA50 and SMA200; exit below SMA200 only",signal:f=>f.price<f.sma200?"sell":f.price>f.sma200&&f.price>f.sma50?"buy":"hold"},
 {id:"sma200",description:"Invest when prior close exceeds SMA200",signal:f=>f.price>f.sma200?"buy":"sell"},
 {id:"buy-hold",description:"Passive SPY",signal:()=>"buy"}
];
const mean=(x:number[])=>x.reduce((a,b)=>a+b,0)/x.length;
export function johnVariantStudy(input:Bar[],start="2016-12-10",end="2026-12-10"){
 const bars=validBars(input).filter(b=>b.t.slice(0,10)<=end);
 const first=bars.findIndex(b=>b.t.slice(0,10)>=start);
 if(first<200||bars.length-first<20)throw Error("Insufficient historical coverage");
 const rows=bars.slice(first).map((b,i)=>({b,date:b.t.slice(0,10),f:indicators(bars.slice(0,first+i))}));
 const gates=[{id:"price-above-sma200",test:(f:Features)=>f.price>f.sma200},{id:"sma50-above-sma200",test:(f:Features)=>f.sma50>f.sma200},{id:"breakout20",test:(f:Features)=>f.breakout},{id:"price-above-sma50",test:(f:Features)=>f.price>f.sma50},{id:"volume1.2",test:(f:Features)=>f.volumeRatio>=1.2},{id:"macd-positive",test:(f:Features)=>f.macdHistogram>0}];
 const gateStats=gates.map(g=>({id:g.id,pass:rows.filter(r=>g.test(r.f)).length,soleFailure:rows.filter(r=>!g.test(r.f)&&gates.every(h=>h===g||h.test(r.f))&&technicalSignal(r.f,r.f)!=="sell").length}));
 function replay(v:Variant,from:string,to:string,costBps=10){
  const sample=rows.filter(r=>r.date>=from&&r.date<=to);if(sample.length<20)throw Error("Insufficient partition");
  let target=0,cash=10000,qty=0,last=10000,peak=10000,dd=0,buys=0,sells=0,invested=0,buySignals=0,sellSignals=0;const ret:number[]=[];const fee=costBps/10000;
  for(const {b,f} of sample){const signal=v.signal(f);if(signal==="buy"){target=1;buySignals++;}if(signal==="sell"){target=0;sellSignals++;}
   if(target&&qty===0){qty=cash/(b.o*(1+fee));cash=0;buys++;}if(!target&&qty>0){cash=qty*b.o*(1-fee);qty=0;sells++;}if(qty>0)invested++;
   const nav=cash+qty*b.c;peak=Math.max(peak,nav);dd=Math.max(dd,1-nav/peak);ret.push(nav/last-1);last=nav;
  }
  const avg=mean(ret),sd=Math.sqrt(mean(ret.map(r=>(r-avg)**2)));
  return {start:sample[0].date,end:sample.at(-1)!.date,sessions:sample.length,returnPct:(last/10000-1)*100,maxDrawdownPct:dd*100,sharpe:sd?avg/sd*Math.sqrt(252):null,transactions:buys+sells,buys,sells,investedSessions:invested,exposurePct:100*invested/sample.length,buySignals,sellSignals,costBps};
 }
 return {start:rows[0].date,end:rows.at(-1)!.date,sessions:rows.length,gateStats,allEntryGates:rows.filter(r=>gates.every(g=>g.test(r.f))).length,variants:variants.map(v=>({id:v.id,description:v.description,full:replay(v,start,end),development:replay(v,start,"2020-12-31"),validation:replay(v,"2021-01-01","2022-12-31"),observed:replay(v,"2023-01-01",end),stressCosts:replay(v,start,end,25)})),limitations:["Exploratory ablations, not independent confirmation; dates already observed. No automatic promotion.","Daily SPY only; adjusted prices, next-open fills, zero cash yield, no leverage.","Each partition restarts with cash. Full-window results carry holdings across years."]};
}
