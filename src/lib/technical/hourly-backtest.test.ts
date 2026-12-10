import {describe,it,expect} from "vitest";
import {hourlyBacktest} from "./hourly-backtest";
import type {Bar} from "./indicators";
function fixture(){
 const sessions:{date:string;open:string;close:string}[]=[], daily:Bar[]=[],raw:Bar[]=[];
 const start=new Date("2025-01-01T00:00:00Z");
 for(let i=0;i<365;i++){
  const d=new Date(start.getTime()+i*86400000);if(d.getUTCDay()===0||d.getUTCDay()===6)continue;
  const date=d.toISOString().slice(0,10),n=sessions.length,price=100+n*.1;
  sessions.push({date,open:"09:30",close:"16:00"});
  daily.push({t:date+"T00:00:00Z",o:price,h:price+1,l:price-1,c:price+.1,v:100000});
  // Locate 09:30 NY without assuming a fixed UTC offset.
  const fmt=new Intl.DateTimeFormat("en-GB",{timeZone:"America/New_York",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const ts=[13,14].map(h=>Date.parse(date+"T"+h+":30:00Z")).find(t=>fmt.format(new Date(t))==="09:30")!;
  for(let j=0;j<26;j++){const p=price+j*.01;raw.push({t:new Date(ts+j*900000).toISOString(),o:p,h:p+.1,l:p-.1,c:p+.02,v:1000});}
 }
 return {sessions,daily,raw,start:sessions[210].date};
}
describe("hourly historical proxy",()=>{
 it("uses closed sessions, daily points and fees",()=>{const f=fixture();const r=hourlyBacktest(f.raw,f.daily,f.sessions,f.start);expect(r.sessions).toBe(f.sessions.length-210);expect(r.metrics.spy.transactions).toBe(1);expect(r.metrics.spy.returnPct).toBeGreaterThan(0);expect(r.points.every(p=>Number.isFinite(p.technical))).toBe(true);});
 it("rejects an incomplete evaluation session",()=>{const f=fixture();const bars=f.raw.filter((_,i)=>i!==210*26+5);expect(()=>hourlyBacktest(bars,f.daily,f.sessions,f.start)).toThrow(/Incomplete 15-minute session/);});
 it("rejects insufficient warm-up",()=>{const f=fixture();expect(()=>hourlyBacktest(f.raw,f.daily,f.sessions,f.sessions[10].date)).toThrow(/warm-up/);});
});
