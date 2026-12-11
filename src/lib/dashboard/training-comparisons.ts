import "server-only";
import {unstable_cache} from "next/cache";
import {sql} from "@/lib/db";
import {loadCompetition} from "./competition";
import {loadTechnicalOverview} from "./technical-overview";
import {compareSamples,pairedReturns,matchedWindow,type Pair} from "../metrics/training-comparison";
type Run={id:string;kind:string;protocol:string;status:string;started_at:string;data_cutoff:string;ai_cost_usd:number;result:{start?:string;end?:string;first_test?:string;last_test?:string;metrics?:Record<string,{returnPct:number}>;points?:Record<string,number|string>[];daily?:{date:string;brier:number;base_brier:number}[];brier?:number;base_brier?:number;test_sessions?:number;selected_signals?:number}|null};
/** Cache only projected historical observations, keyed by the row's database version.
 * Live paper points remain uncached. Never load full research archives for a dashboard. */
async function historyRuns():Promise<Run[]>{
 const meta=await sql()< (Omit<Run,"result">&{version:string})[]>`select id,kind,protocol,status,started_at::text,data_cutoff::text,ai_cost_usd::float8,xmin::text version from training_runs order by started_at desc,id`;
 return Promise.all(meta.map(async ({version,...r})=>{
  const load=unstable_cache(async()=>{
   const [row]=await sql()< {result:Run["result"]}[]>`select case when result is null then null else jsonb_build_object('start',result->'start','end',result->'end','first_test',result->'first_test','last_test',result->'last_test','metrics',result->'metrics','points',case when jsonb_typeof(result->'points')='array' then (select jsonb_agg(jsonb_build_object('date',p->'date','strategy',p->'strategy','technical',p->'technical','spy',p->'spy') order by n) from jsonb_array_elements(result->'points') with ordinality x(p,n)) else null end,'daily',case when kind='ed_statistical' and jsonb_typeof(result->'daily')='array' then (select jsonb_agg(jsonb_build_object('date',p->'date','brier',p->'brier','base_brier',p->'base_brier') order by n) from jsonb_array_elements(result->'daily') with ordinality x(p,n)) else null end,'brier',result->'brier','base_brier',result->'base_brier','test_sessions',result->'test_sessions','selected_signals',result->'selected_signals') end result from training_runs where id=${r.id} and xmin::text=${version}`;
   if(!row)throw Error("Historical comparison changed during read");
   return row.result;
  },["training-comparison-projected-v1",r.id,version],{revalidate:86400});
  return {...r,result:await load()};
 }));
}
export async function loadTrainingComparisons(){
 const [runs,competition,technical]=await Promise.all([
 historyRuns(),
 loadCompetition().catch(()=>null),loadTechnicalOverview(true).catch(()=>[])]);
 const live=new Map<string,{name:string;model:string|null;start:string|null;end:string|null;points:{date:string;value:number}[];ret:number|null;market:number|null}>();
 if(competition&&!competition.experiment.isMock){
 for(const row of competition.rows.filter(r=>r.kind==="ai_agent")){
 const kind=row.key==="ai-main"?"fundamental":row.name.toLowerCase()==="cliff"?"hybrid":null;if(!kind)continue;
 const points=competition.points.flatMap(p=>typeof p[row.key]==="number"&&String(p.date)>=String(row.startDate)?[{date:String(p.date),value:p[row.key] as number}]:[]);
 live.set(kind,{name:row.name,model:row.model,start:row.startDate,end:points.at(-1)?.date??null,points,ret:row.cumulativeReturn==null?null:row.cumulativeReturn*100,market:row.benchmarkSameWindow==null?null:row.benchmarkSameWindow*100});
 }}
 const control=technical.find(t=>t.strategy==="spy");
 for(const t of technical.filter(t=>t.frequency==="daily"||t.frequency==="hourly")){
 const kind=t.frequency==="daily"?"john_daily":"john_hourly";
 const points=t.points.filter(p=>p.date>=t.start_date).map(p=>({date:p.date,value:p.index}));
 const base=t.points[0],last=t.points.at(-1),cb=control?.points.find(p=>p.date===base?.date),cl=control?.points.find(p=>p.date===last?.date);
 live.set(kind,{name:t.name,model:null,start:t.start_date,end:points.at(-1)?.date??null,points,ret:t.returnPct==null?null:t.returnPct*100,market:cb&&cl&&cb.index>0?(cl.index/cb.index-1)*100:null});
 }
 const prepared=runs.map(r=>{
 const v=r.result,key=v?.metrics?.strategy?"strategy":"technical",a=v?.metrics?.[key]?.returnPct??null,b=v?.metrics?.spy?.returnPct??null;
 const pairs:Pair[]=(v?.points??[]).map(p=>({date:String(p.date),a:Number(p[key]),b:Number(p.spy)}));
 const edValues=r.status==="completed"&&r.kind==="ed_statistical"?(v?.daily??[]).filter(p=>Number.isFinite(p.base_brier)&&Number.isFinite(p.brier)).map(p=>p.base_brier-p.brier):[];
 const active=r.status==="completed"&&a!==null&&b!==null?pairedReturns(pairs,10000):edValues;
 const l=live.get(r.kind),overlap=l&&r.status==="completed"?matchedWindow(pairs,l.points):null;
 const {result:_,...meta}=r;
 return {...meta,start:v?.start??v?.first_test??null,end:v?.end??v?.last_test??null,ret:a,market:b,delta:a!==null&&b!==null?a-b:null,active,overlap,live:l?{name:l.name,model:l.model,start:l.start,end:l.end,ret:l.ret,market:l.market}:null,ed:r.kind==="ed_statistical"?{brier:v?.brier??null,base:v?.base_brier??null,signals:v?.selected_signals??null,sessions:v?.test_sessions??null}:null};
 });
 const marketTests=compareSamples(prepared.map(r=>({values:r.active,delta:r.ed&&r.ed.brier!==null&&r.ed.base!==null?r.ed.base-r.ed.brier:r.delta})));
 const liveTests=compareSamples(prepared.map(r=>({values:r.overlap?.values??[],delta:r.overlap?.delta??null})));
 return prepared.map(({active,overlap,...r},i)=>({...r,marketTest:marketTests[i],overlap:overlap?{start:overlap.start,end:overlap.end,n:overlap.n,test:overlap.test,live:overlap.live,market:overlap.market,delta:overlap.delta}:null,liveTest:liveTests[i]}));
}
