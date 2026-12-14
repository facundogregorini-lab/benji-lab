import {parseResearchPlan,type ResearchPlan} from "./research-reuse";
type Identity={participantId:string;experimentId:string;settingsVersion:number;promptVersion:string;model:string};
export type IncrementalBaseline={identity:Identity;input:string;plan:ResearchPlan;valid:boolean};
type Row=Record<string,unknown>;
const isRecord=(x:unknown):x is Row=>!!x&&typeof x==="object"&&!Array.isArray(x);
const stable=(x:unknown):unknown=>Array.isArray(x)?x.map(stable):isRecord(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const equal=(a:unknown,b:unknown)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const snapshot=(input:string):Row|null=>{try{const v=JSON.parse(input.slice(input.indexOf("\n")+1));return isRecord(v)?v:null;}catch{return null;}};
function rows(x:unknown):Map<string,Row>|null{
 if(!Array.isArray(x))return null;
 const m=new Map<string,Row>();
 for(const r of x){if(!isRecord(r)||typeof r.symbol!=="string"||m.has(r.symbol))return null;m.set(r.symbol,r);}
 return m;
}
/** A planner-only variant: the final decision still receives the complete current snapshot and all tools.
 * No previously retrieved news, portfolio payload or market values are treated as current.
 * No materiality threshold is assumed: exact changes are preserved, and every unknown field stays full.
 */
export function buildIncrementalResearchInput(input:string,identity:Identity,prior:IncrementalBaseline,allowed:readonly string[],limit:number):string|null{
 if(!prior.valid||!equal(identity,prior.identity))return null;
 const now=snapshot(input),before=snapshot(prior.input);
 if(!now||!before||now.run_type!=="daily"||now.is_scheduled_rebalance!==false)return null;
 if(!isRecord(now.data_cutoff)||!isRecord(before.data_cutoff)||!equal(now.universe,before.universe)||!equal(now.data_sources,before.data_sources))return null;
 const currentDate=String(now.data_cutoff.news_until),oldDate=String(before.data_cutoff.news_until);
 const elapsed=Date.parse(currentDate)-Date.parse(oldDate);
 if(!Number.isFinite(elapsed)||elapsed<=0||elapsed>4*86400000||typeof now.trading_date!=="string"||typeof before.trading_date!=="string"||now.trading_date<=before.trading_date)return null;
 if(typeof now.data_cutoff.prices_through!=="string"||typeof before.data_cutoff.prices_through!=="string"||now.data_cutoff.prices_through<=before.data_cutoff.prices_through)return null;
 const plan=parseResearchPlan(prior.plan,allowed,limit);if(!plan)return null;
 const previous=rows(before.candidates),current=rows(now.candidates);if(!previous||!current)return null;
 const unchanged:string[]=[],changed:Row[]=[],removed:string[]=[];
 for(const [symbol,row] of current){if(previous.has(symbol)&&equal(row,previous.get(symbol)))unchanged.push(symbol);else changed.push(row);}
 for(const symbol of previous.keys())if(!current.has(symbol))removed.push(symbol);
 // Keep the complete current portfolio, holdings, market, technical evidence, history and all other fields.
 const packet={...now,candidates:changed,incremental_planner:{version:"delta-v1",baseline_cutoff:oldDate,unchanged_candidate_symbols:unchanged,removed_candidate_symbols:removed,current_candidate_order:[...current.keys()],previous_queries_only:plan.requests,note:"Plan previo, no evidencia actual. Consultá noticias y datos con corte actual; cualquier candidato no expandido puede consultarse nuevamente. No interpretes ausencia de cambios como ausencia de riesgo. El decisor recibe el snapshot completo."}};
 const result=JSON.stringify(packet);
 return result.length<input.length?result:null;
}
