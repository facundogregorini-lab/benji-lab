"use client";
import {CartesianGrid,Line,LineChart,ResponsiveContainer,Tooltip,XAxis,YAxis} from "recharts";
type Point={date:string;technical:number;sma200:number;spy:number};
export function TechnicalBacktestChart({points}:{points:Point[]}){
 const data=points.map(p=>({date:p.date,technical:(p.technical/10000-1)*100,sma200:(p.sma200/10000-1)*100,spy:(p.spy/10000-1)*100}));
 if(data.length<2)return null;
 return <div className="h-72 w-full"><ResponsiveContainer width="100%" height="100%"><LineChart data={data}><CartesianGrid stroke="#343740" vertical={false}/><XAxis dataKey="date" minTickGap={60} tickFormatter={d=>String(d).slice(0,7)} tick={{fill:"#9aa1ab",fontSize:11}}/><YAxis width={50} tickFormatter={v=>v+"%"} tick={{fill:"#9aa1ab",fontSize:11}}/><Tooltip formatter={v=>typeof v==="number"?v.toFixed(2)+"%":"—"} contentStyle={{background:"#17191e",border:"1px solid #363840"}}/><Line dataKey="technical" name="Reglas John" stroke="#91a9d8" dot={false} strokeWidth={2} isAnimationActive={false}/><Line dataKey="sma200" name="SMA 200" stroke="#8ab29d" dot={false} isAnimationActive={false}/><Line dataKey="spy" name="SPY" stroke="#b2b2bc" dot={false} isAnimationActive={false}/></LineChart></ResponsiveContainer></div>;
}
