import {digest,validateDataset,runResearch,type Dataset,type Plan} from "./research-protocol";
import {runWalkForward} from "./walk-forward";
export const SPY_RANGE={start:"2016-01-01",end:"2026-12-10"} as const;
export type CloudBar={t:string;o:number;c:number};
const ny=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});
export function buildCloudDataset(raw:CloudBar[],calendar:{date:string}[],start=SPY_RANGE.start,end=SPY_RANGE.end):Dataset{
 if(!raw.length||raw.length>4000||!calendar.length||calendar.length>4000)throw Error("Unexpected source size");
 const expectedSessions=calendar.map(x=>x.date).filter(x=>x>=start&&x<=end).sort();
 const bars=raw.map(x=>({date:ny.format(new Date(x.t)),open:x.o,close:x.c})).filter(x=>x.date>=start&&x.date<=end).sort((a,b)=>a.date.localeCompare(b.date));
 const d:Dataset={symbol:"SPY",source:"alpaca:sip:daily:all+alpaca:calendar",adjustment:"all",bars,expectedSessions,sha256:digest(bars)};
 validateDataset(d);
 if(expectedSessions.length<2400)throw Error("Incomplete decade coverage");
 return d;
}
export function cloudPlan(d:Dataset):Plan{
 validateDataset(d);
 const dates=d.expectedSessions;
 const window=(from:string,to:string)=>{const s=dates.filter(x=>x>=from&&x<=to);if(s.length<60)throw Error("Missing required historical window");return {start:s[0],end:s[s.length-1]};};
 return {development:window("2018-01-01","2020-12-31"),validation:window("2021-01-01","2022-12-31"),observed:window("2023-01-01",SPY_RANGE.end),costBps:10,stressBps:25,maxCandidates:40};
}
export function evaluateCloudDataset(d:Dataset){
 const p=cloudPlan(d),dates=d.expectedSessions;
 const r=runResearch(d,p);
 const walk=runWalkForward(d,{evaluationStart:p.validation.start,end:p.observed.end,trainSessions:504,testSessions:63,costBps:10,stressBps:25,maxSleeves:2,maxWeight:.5});
 return {symbol:d.symbol,source:d.source,dataHash:d.sha256,calendarHash:digest(d.expectedSessions),sessions:dates.length,first:dates[0],last:dates.at(-1),attempted:r.results.length,completed:r.results.filter(x=>x.status==="completed").length,failed:r.results.filter(x=>x.status==="failed").length,eligible:r.candidates.length,benchmark:r.controls,walkForward:{portfolio:walk.portfolio,stress:walk.stress,market:walk.market,folds:walk.folds.length},aiCostUsd:0,classification:"exploratory" as const,promotionAllowed:false as const};
}
