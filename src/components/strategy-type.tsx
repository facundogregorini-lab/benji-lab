"use client";
import {useState} from "react";
import {Select,Label} from "@/components/ui";
export function StrategyType({fundamental,technical,hybrid}:{fundamental:React.ReactNode;technical:React.ReactNode;hybrid?:React.ReactNode}){
 const [type,setType]=useState("fundamental");
 return <div className="space-y-4"><div><Label>Técnica de inversión</Label><Select value={type} onChange={e=>setType(e.target.value)}><option value="fundamental">Análisis fundamental</option><option value="technical">Análisis técnico</option>{hybrid&&<option value="hybrid">Híbrida · fundamental + técnica</option>}</Select></div>{type==="technical"?technical:type==="hybrid"?hybrid:fundamental}</div>;
}
