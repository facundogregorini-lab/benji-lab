import {hypothesisId,type Hypothesis} from "./research-protocol";
import type {StrategySpec} from "./strategy-experiment";
export type DevelopmentEvidence={id:string;strategy:StrategySpec;status:string;development:{sharpe:number|null;drawdownPct:number;transactions:number}|null};
// Fixed search rule: rank by development only, never validation/observed returns.
// All candidates are exploratory; later family correction includes all tried variants.
export function deriveNextHypotheses(evidence:readonly DevelopmentEvidence[],limit=8):Hypothesis[]{
 if(!Number.isInteger(limit)||limit<1||limit>8||evidence.length>100)throw Error("Invalid adaptive budget");
 const seen=new Set(evidence.map(e=>e.id)),out:Hypothesis[]=[];
 const ranked=evidence.filter(e=>e.status==="completed"&&e.strategy.kind!=="buy_hold"&&e.development?.sharpe!=null&&Number.isFinite(e.development.sharpe)&&e.development.transactions>0&&e.development.drawdownPct<=35).sort((a,b)=>b.development!.sharpe!-a.development!.sharpe!||a.id.localeCompare(b.id));
 for(const e of ranked){
  const s=e.strategy;if(s.kind==="buy_hold")continue;
  for(const delta of [-5,5,-10,10]){
   const lookback=s.lookback+delta;if(lookback<2||lookback>252)continue;
   const strategy:StrategySpec=s.kind==="trend"||s.kind==="momentum"?{kind:s.kind,lookback}:{kind:s.kind,lookback,entryPct:s.entryPct};
   const id=hypothesisId(strategy);if(seen.has(id))continue;seen.add(id);
   out.push({strategy,reason:"Predefined neighborhood around development-ranked strategy "+e.id.slice(0,12)});
   if(out.length===limit)return out;
  }
 }
 return out;
}
