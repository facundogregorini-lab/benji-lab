import "server-only";
import {sql} from "@/lib/db";
export type BenchySettings={benchy_enabled:boolean;benchy_frequency:"daily"|"weekdays"|"weekly"|"monthly";benchy_hour:number;benchy_minute:number;benchy_weekday:number;benchy_monthday:number;benchy_set_budget_usd:number;monthly_ai_budget_usd:number;enabled:boolean};
export async function getBenchySettings():Promise<BenchySettings>{
 const [s]=await sql()<BenchySettings[]>`select enabled,benchy_enabled,benchy_frequency,benchy_hour,benchy_minute,benchy_weekday,benchy_monthday,benchy_set_budget_usd::float8,monthly_ai_budget_usd::float8 from training_settings where id`;
 if(!s)throw Error("Training settings missing");return s;
}
export function localScheduleParts(now:Date){
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Argentina/Buenos_Aires",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23",weekday:"short"}).formatToParts(now);
 const get=(k:string)=>parts.find(p=>p.type===k)!.value;
 return {date:get("year")+"-"+get("month")+"-"+get("day"),day:Number(get("day")),weekday:["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].indexOf(get("weekday")),hour:Number(get("hour")),minute:Number(get("minute"))};
}
export function isBenchyDue(s:BenchySettings,now=new Date()){
 if(!s.benchy_enabled)return false;
 const p=localScheduleParts(now),t=p.hour*60+p.minute,target=s.benchy_hour*60+s.benchy_minute;
 if(t<target||t>=target+120)return false;
 return s.benchy_frequency==="daily"||s.benchy_frequency==="weekdays"&&p.weekday>=1&&p.weekday<=5||s.benchy_frequency==="weekly"&&p.weekday===s.benchy_weekday||s.benchy_frequency==="monthly"&&p.day===s.benchy_monthday;
}
export function formatBenchyTime(s:BenchySettings){return String(s.benchy_hour).padStart(2,"0")+":"+String(s.benchy_minute).padStart(2,"0");}
