import type { DailyPoint } from "./performance";
export function openingSeries(points:DailyPoint[],start:string|null,capital:number,baseDate:string):DailyPoint[]{
 if(!start||!points.length||points[0].date!==start||!Number.isFinite(capital)||capital<=0||baseDate>=start)return points;
 return [{date:baseDate,value:capital},...points];
}
/** Same-session open as inception, adjusted close series carries reinvested dividend return. */
export function benchmarkWindow(points:DailyPoint[],dates:string[],start:string,baseDate:string,open:number,close:number):DailyPoint[]{
 const byDate=new Map(points.map(p=>[p.date,p.value]));
 const startValue=byDate.get(start);
 if(startValue==null||!Number.isFinite(open)||!Number.isFinite(close)||open<=0||close<=0||baseDate>=start)return [];
 const window=dates.filter(d=>d>=start).map(date=>({date,value:byDate.get(date)}));
 if(!window.length||window[0].date!==start||window.some(p=>p.value==null))return [];
 return [{date:baseDate,value:startValue*open/close},...window.map(p=>({date:p.date,value:p.value!}))];
}
