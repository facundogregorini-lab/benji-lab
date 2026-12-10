import "server-only";
import {getBars} from "@/lib/data/repo";
import {addDays} from "@/lib/calendar/time";
import {indicators,type Bar} from "@/lib/technical/indicators";
/** Evidence available at the same completed-session cutoff as the fundamental screen. */
export async function hybridEvidence(symbols:string[],cutoff:string){
 const rows=await getBars([...new Set(symbols)],addDays(cutoff,-550),cutoff,"all");
 const groups=new Map<string,Bar[]>();
 for(const r of rows){const b=groups.get(r.symbol)??[];if(r.volume!=null)b.push({t:String(r.date).slice(0,10)+"T00:00:00Z",o:Number(r.open),h:Number(r.high),l:Number(r.low),c:Number(r.close),v:Number(r.volume)});groups.set(r.symbol,b);}
 const result:Record<string,unknown>={};
 for(const s of symbols){const b=groups.get(s)??[];try{if(b.length<200||b.at(-1)?.t.slice(0,10)!==cutoff)continue;const f=indicators(b);result[s]={as_of:cutoff,source:"alpaca:daily:adjusted-all",bars:b.length,...f};}catch{/* no fabricated evidence */}}
 return result;
}
export const HYBRID_POLICY="Híbrido fundamental-led v1: la tesis económica y el margen de seguridad determinan elegibilidad. Para cada compra/aumento exigí evidencia técnica fechada del activo en technical_evidence; si falta, no aumentes exposición. Evaluá SMA 20/50/200, momentum, soporte/resistencia, volumen, ATR, canales y confirmación; usá Fibonacci/RSI/MACD sólo como complementos. Decidí si entrar, escalonar, reducir tamaño o esperar. Explicá en cada tesis el fundamento económico, la evidencia técnica concreta, las señales contradictorias y el nivel de invalidación. No liquides una tesis válida sólo por ruido de precio. Nunca inventes datos; mantené las restricciones de riesgo y horizonte de mediano/largo plazo.";
