/** Audit-only calculations, versioned independently of investment strategies. */
export const AUDIT_VERSION="benchy-v2";
export type Point={date:string;index:number};
export function hasStructuredRisks(value:unknown):boolean{
 const v=Array.isArray(value)?value:value&&typeof value==="object"?(value as {risks?:unknown}).risks:null;
 return Array.isArray(v)&&v.some(x=>typeof x==="string"&&x.trim().length>0);
}
export function alignedWindow(series:Record<string,Point[]>,benchmark:Point[],cutoff:string){
 const maps=Object.entries(series).map(([id,pts])=>[id,new Map(pts.filter(p=>p.date<=cutoff&&Number.isFinite(p.index)&&p.index>0).map(p=>[p.date,p.index]))] as const);
 const bm=new Map(benchmark.filter(p=>p.date<=cutoff&&p.index>0&&Number.isFinite(p.index)).map(p=>[p.date,p.index]));
 const dates=[...bm.keys()].filter(d=>maps.length>0&&maps.every(([,m])=>m.has(d))).sort();
 const start=dates[0]??null,end=dates.at(-1)??null,n=Math.max(0,dates.length-1);
 const returnPct=(m:Map<string,number>)=>start&&end&&n>0?100*(m.get(end)!/m.get(start)!-1):null;
 const b=returnPct(bm);
 return {start,end,intervals:n,benchmarkPct:b,rows:maps.map(([id,m])=>{const r=returnPct(m);return {id,returnPct:r,excessPct:r!==null&&b!==null?r-b:null};}),descriptiveOnly:true};
}
type TechnicalReview={signal:string;action:string|null;ai_status:string;cost:number};
export function incrementalReview(rows:TechnicalReview[]){
 const valid=rows.filter(r=>r.ai_status==="completed"&&["buy","sell","hold","flat"].includes(r.action??""));
 const overrides=valid.filter(r=>r.action!==r.signal);
 const vetoes=overrides.filter(r=>(r.action==="hold"&&r.signal!=="hold")||r.action==="flat");
 return {attempts:rows.length,valid:valid.length,failedOrPending:rows.length-valid.length,confirmed:valid.length-overrides.length,vetoes:vetoes.length,invalidOverrides:overrides.length-vetoes.length,aiCostUsd:rows.reduce((s,r)=>s+Number(r.cost||0),0),pnlIncrement:null,limitation:"Paired decisions on identical inputs; counterfactual execution return is not measured. Confirmation is not evidence of alpha."};
}
type Metric={id:string;score:number|null;checks:{label:string;ok:boolean}[]};
type Agent={id:string;score:number|null;coverage:number;metrics:Metric[]};
type Finding={agent_id:string;priority:string;finding:string;proposal:string;evidence:string};
export function compareAudits(current:Agent[],previous:{rubricVersion?:string;agents?:Agent[];date?:string}|null,priorFindings:Finding[],version:string,date:string){
 const comparable=previous?.rubricVersion===version&&previous.date!==date;
 return {previousDate:previous?.date??null,comparable,agents:current.map(a=>{const old=previous?.agents?.find(x=>x.id===a.id);return {id:a.id,previousScore:old?.score??null,currentScore:a.score,delta:comparable&&old?.coverage===a.coverage&&old.score!==null&&a.score!==null?a.score-old.score:null,checks:a.metrics.flatMap(m=>m.checks.map(c=>{const prior=old?.metrics?.find(x=>x.id===m.id)?.checks.find(x=>x.label===c.label);return {criterion:m.id,label:c.label,status:!comparable||!prior?"unverified":prior.ok===c.ok?c.ok?"still_passing":"persistent":c.ok?"resolved":"regressed"};}))};}),priorFindings:priorFindings.slice(0,12),limitation:"Score differences require same rubric, distinct evidence session and coverage. Narrative findings require explicit evidence before declaring resolved."};
}
export function relativeDifference(a:number,b:number,tolerance=0.00015){return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=tolerance*Math.max(1,Math.abs(b));}
