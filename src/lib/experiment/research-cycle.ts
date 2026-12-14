import "server-only";
import {historicalAdmission} from "@/lib/infra/neon-usage";
import {createHash} from "node:crypto";
import {sql} from "@/lib/db";
import {tradingDays} from "@/lib/calendar/market";
import {nyDate,nyMinutes,parseHHMM,addDays} from "@/lib/calendar/time";
import {getBenchySettings} from "./benchy-schedule";
import {sleeve,isCandidate,promotionGate,RESEARCH_PROTOCOL,HOLDOUT_SESSIONS,REPLAY_SESSIONS,type Kind,type Point} from "./research-sleeve";
const hash=(x:unknown)=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const protocolByKind:Record<Kind,string>={fundamental:"buffy-pit-factor-proxy-10y-v1",hybrid:"cliff-pit-factor-proxy-10y-v1",john_daily:"john-fixed-rule-10y-v1",john_hourly:"john-hourly-fixed-10y-v1"};
type Evidence={kind:Kind;session_date:string;source_key:string;version_key:string;nav:number;market_nav:number;evidence:unknown};
type Hypothesis={id:string;kind:Kind;allocation_pct:number;status:string;source_key:string|null;version_key:string|null;created_at:string;updated_at:string;historical:unknown;replay:{anchorDate?:string}|null};
const compact=(r:ReturnType<typeof sleeve>)=>{const {points,...rest}=r;return rest;};
/** Preserve production evidence; never touch live settings, positions, broker or order tables. */
export async function captureResearchEvidence(now=new Date()){
 const today=nyDate(now),cal=await tradingDays(addDays(today,-10),today);
 const date=cal.filter(d=>d.date<today||nyMinutes(now)>=parseHHMM(d.close)+35).at(-1);
 if(!date)return {captured:0};
 const d=date.date;
 const exp=await sql()<{id:string}[]>`select id from experiments where not is_mock and status='active' order by created_at desc limit 1`;
 if(!exp.length)return {captured:0};
 const experiment=exp[0].id;
 let captured=0;
 const funds=await sql()< {id:string;slug:string;display_name:string;nav:number;market:number;snapshot:unknown;benchmark:unknown}[]>`select p.id,p.slug,p.display_name,s.total_value::float8 nav,b.total_value::float8 market,to_jsonb(s) snapshot,to_jsonb(b) benchmark from participants p join portfolio_snapshots s on s.participant_id=p.id and s.date=${d} and s.prices_as_of=s.date and not s.is_mock join participants c on c.experiment_id=p.experiment_id and c.slug='control-spy' join portfolio_snapshots b on b.participant_id=c.id and b.date=s.date and b.prices_as_of=b.date and not b.is_mock where p.experiment_id=${experiment} and p.active and p.kind='ai_agent' and (p.slug='ai-main' or lower(p.display_name)='cliff')`;
 for(const f of funds){
  const kind:Kind=f.slug==="ai-main"?"fundamental":"hybrid";
  const exists=await sql()`select 1 from research_evidence where kind=${kind} and session_date=${d} and source_key=${f.id}`;
  if(exists.length)continue;
  const runs=await sql()`select id,status from agent_runs where participant_id=${f.id} and trading_date=${d} and not is_mock and not dry_run order by started_at,id`;
  const [last]=await sql()<{settings_version:number;prompt_version:string;model_resolved:string|null}[]>`select settings_version,prompt_version,model_resolved from agent_runs where participant_id=${f.id} and trading_date<=${d} and not is_mock and not dry_run and status='succeeded' and output_valid order by trading_date desc,started_at desc limit 1`;

  const [cfg]=await sql()<{version:number}[]>`select version from settings_versions where experiment_id=${experiment} and created_at<=((${d}::date+1)::timestamp at time zone 'America/New_York') order by version desc limit 1`;
  const version=hash({settings:cfg?.version??null,prompt:last?.prompt_version??null,model:last?.model_resolved??null});
  const valid=!!last&&!!cfg&&last.settings_version===cfg.version&&!runs.some(r=>r.status==="failed"||r.status==="running");
  if(!Number.isFinite(f.nav)||!Number.isFinite(f.market)||f.nav<=0||f.market<=0)continue;
  const rows=await sql()`insert into research_evidence(kind,session_date,source_key,version_key,nav,market_nav,evidence) values(${kind},${d},${f.id},${version},${f.nav},${f.market},${sql().json({snapshot:f.snapshot,benchmark:f.benchmark,valid,version:cfg?.version??null,reason:valid?null:"Missing valid run/configuration match or failed analysis"} as never)}::jsonb || jsonb_build_object('runs',coalesce((select jsonb_agg(to_jsonb(r) order by r.started_at,r.id) from (select id,trading_date::text,run_type,status,model_requested,model_resolved,prompt_version,settings_version,input_hash,input_snapshot,tool_calls,output,output_valid,agent_config,finished_at,started_at from agent_runs where participant_id=${f.id} and trading_date=${d} and not is_mock and not dry_run) r),'[]'::jsonb),'decisions',coalesce((select jsonb_agg(to_jsonb(v) order by v.created_at,v.id) from (select id,run_id,symbol,action,current_weight,target_weight,reference_price,reference_price_as_of,thesis,risks,sources,invalidation_conditions,created_at from decisions where participant_id=${f.id} and trading_date=${d} and not is_mock and not dry_run) v),'[]'::jsonb))) on conflict do nothing returning kind`;captured+=rows.length;
 }
 const tech=await sql()<{id:string;frequency:string;model:string|null;policy:unknown;nav:number;market:number;mark:string}[]>`select a.id,a.frequency,a.model,jsonb_build_object('mandate',a.mandate,'risk_profile',a.risk_profile,'max_exposure',a.max_exposure,'model',a.model,'reasoning_effort',a.reasoning_effort,'ai_enabled',a.ai_enabled) policy,m.value::float8 nav,b.value::float8 market,m.bar_end::text mark from technical_agents a join technical_paper_marks m on m.strategy=a.id and (m.bar_end at time zone 'America/New_York')::date=${d} and to_char(m.bar_end at time zone 'America/New_York','HH24:MI')=${date.close} join technical_paper_marks b on b.strategy='spy' and b.bar_end=m.bar_end where a.monitoring_enabled and a.id in ('john','aurora')`;
 for(const t of tech){
  const kind:Kind=t.id==="john"?"john_daily":"john_hourly";
  const exists=await sql()`select 1 from research_evidence where kind=${kind} and session_date=${d} and source_key=${experiment+":"+t.id}`;
  if(exists.length)continue;
  const runs=await sql()`select id,model,ai_status,coalesce(jsonb_typeof(indicators->'policy')<>'null',false) as has_policy from technical_runs where agent_id=${t.id} and (bar_end at time zone 'America/New_York')::date=${d} order by bar_end,id`;
  const models=[...new Set(runs.map(r=>r.model).filter(Boolean))].sort();
  const version=hash({policy:t.policy,models});
  const valid=runs.length>0&&runs.every(r=>r.ai_status==="completed"&&r.has_policy===true)&&models.length===1;
  if(!Number.isFinite(t.nav)||!Number.isFinite(t.market)||t.nav<=0||t.market<=0)continue;
  const rows=await sql()`insert into research_evidence(kind,session_date,source_key,version_key,nav,market_nav,evidence) values(${kind},${d},${experiment+":"+t.id},${version},${t.nav},${t.market},${sql().json({mark:t.mark,policy:t.policy,valid,reason:valid?null:"Missing valid technical evidence"} as never)}::jsonb || jsonb_build_object('runs',coalesce((select jsonb_agg(to_jsonb(r) order by r.bar_end,r.id) from (select id,bar_end::text,model,ai_status,signal,indicators,ai_decision,cost_usd from technical_runs where agent_id=${t.id} and (bar_end at time zone 'America/New_York')::date=${d}) r),'[]'::jsonb))) on conflict do nothing returning kind`;captured+=rows.length;
 }
 return {date:d,captured};
}
export async function registerResearchCandidate(auditId:string,proposal:unknown){
 if(!isCandidate(proposal))return {registered:false,reason:"No supported proposal"};
 const rows=await sql()`insert into research_hypotheses(audit_id,kind,protocol,allocation_pct,rationale) select ${auditId},${proposal.kind},${RESEARCH_PROTOCOL},${proposal.allocationPct},${proposal.rationale} where exists(select 1 from benchy_audits where id=${auditId} and status='completed') and exists(select 1 from training_settings where id and enabled and benchy_enabled) on conflict do nothing returning id`;
 return {registered:rows.length>0};
}
export async function researchSummary(){
 const [hypotheses,coverage]=await Promise.all([
 sql()`select id,kind,allocation_pct,rationale,status,reason,created_at::text,historical,replay,prospective from research_hypotheses order by created_at desc limit 20`,
 sql()`select kind,count(*)::int sessions,count(*) filter(where evidence->>'valid'='true')::int valid,min(session_date)::text first,max(session_date)::text last from research_evidence group by kind order by kind`]);
 return {protocol:RESEARCH_PROTOCOL,scope:"Static capital sleeve using recorded production NAV; no new LLM decisions, no per-order replay or brokerage; cash earns zero.",hypotheses,coverage};
}
export async function advanceResearch(now=new Date()){
 const settings=await getBenchySettings();if(!settings.enabled||!settings.benchy_enabled)return {skipped:"Research paused"};
 const captured=await captureResearchEvidence(now);
 const admission=await historicalAdmission();
 // Reconcile a completed audit if registration was interrupted after the paid call.
 const proposals=await sql()<{id:string;candidate:unknown}[]>`select id,assessment->'candidate' candidate from benchy_audits where status='completed' and jsonb_typeof(assessment->'candidate')='object' and not exists(select 1 from research_hypotheses h where h.audit_id=benchy_audits.id) order by audit_date limit 30`;
 for(const p of proposals)await registerResearchCandidate(p.id,p.candidate);
 const hs=await sql()<Hypothesis[]>`select id,kind,allocation_pct,status,source_key,version_key,created_at::text,updated_at::text,historical,replay from research_hypotheses where status in ('registered','historical','shadow') order by created_at`;
 for(const h of hs){
  try{
   if(h.status==="registered"){
    if(!admission.allowed)continue;
    const [base]=await sql()<{id:string;result:{points:Record<string,unknown>[];sessions:number}}[]>`select id,jsonb_build_object('points',result->'points','sessions',result->'sessions') result from training_runs where protocol=${protocolByKind[h.kind]} and status='completed' order by data_cutoff desc limit 1`;
    if(!base)continue;
    const pts:Point[]=base.result.points.map(p=>({date:String(p.date),champion:Number(p.strategy??p.technical),market:Number(p.spy)}));
    if(pts.length!==base.result.sessions||pts.length<2400)throw Error("Incomplete historical baseline");
    const result=sleeve(pts,h.allocation_pct,10000);
    await sql()`update research_hypotheses set status='historical',historical=${sql().json({...compact(result),baselineRunId:base.id,fidelity:"proxy only",confidence:"exploratory, previously observed data"} as never)},updated_at=now(),reason='Esperando 20 sesiones paper completas de la misma versión' where id=${h.id} and status='registered'`;
    h.status="historical";
   }
   const rows=await sql()<Evidence[]>`select kind,session_date::text,source_key,version_key,nav::float8,market_nav::float8,jsonb_build_object('valid',evidence->'valid') evidence from research_evidence where kind=${h.kind} and session_date<=(${nyDate(now)}::date) order by session_date,source_key`;
   if(h.status==="historical"){
    const last=rows.at(-1);if(!last)continue;
    const same=rows.filter(r=>r.source_key===last.source_key&&r.version_key===last.version_key);
    const dates=await tradingDays(same[0].session_date,last.session_date);
    const window=dates.slice(-(REPLAY_SESSIONS+1));
    const map=new Map(same.map(r=>[r.session_date,r]));
    const sample=window.map(d=>map.get(d.date));
    if(sample.length!==REPLAY_SESSIONS+1||sample.some(r=>!r||!(r.evidence as {valid:boolean}).valid))continue;
    const pts=sample.map(r=>({date:r!.session_date,champion:r!.nav,market:r!.market_nav}));
    const replay=sleeve(pts,h.allocation_pct);
    // Historical / replay evidence is exploratory; no claim that lower-fidelity ranks predict high-fidelity winners.
    // Only reject a malformed or risk-worsening sleeve; freeze the first actual future close as an anchor.
    if(replay.challenger.drawdownPct>replay.champion.drawdownPct+1e-8){await sql()`update research_hypotheses set status='rejected',replay=${sql().json(compact(replay) as never)},reason='Replay: deterioro de drawdown',updated_at=now() where id=${h.id} and status='historical'`;continue;}
    const anchorDate=(await tradingDays(addDays(nyDate(now),1),addDays(nyDate(now),14)))[0]?.date;
    if(!anchorDate)continue;
    await sql()`update research_hypotheses set status='shadow',source_key=${last.source_key},version_key=${last.version_key},replay=${sql().json({...compact(replay),anchorDate,fidelity:"recorded paper allocation only"} as never)},reason='Protocolo congelado: 252 retornos futuros; sin promoción automática',updated_at=now() where id=${h.id} and status='historical'`;
    continue;
   }
   if(h.status==="shadow"&&h.replay?.anchorDate){
    const anchor=h.replay.anchorDate;
    const last=rows.at(-1);if(!last||last.session_date<anchor)continue;
    const expected=(await tradingDays(anchor,last.session_date)).slice(0,HOLDOUT_SESSIONS+1);
    const m=new Map(rows.filter(r=>r.source_key===h.source_key).map(r=>[r.session_date,r]));
    const sample=expected.map(d=>m.get(d.date));
    if(sample.some(r=>!r||r.version_key!==h.version_key||!(r.evidence as {valid:boolean}).valid)){
     await sql()`update research_hypotheses set status='blocked',reason='Sesión faltante, análisis fallido o versión productiva modificada; no se reinicia ni imputa el holdout',updated_at=now() where id=${h.id} and status='shadow'`;continue;
    }
    if(sample.length<2)continue;
    const r=sleeve(sample.map(p=>({date:p!.session_date,champion:p!.nav,market:p!.market_nav})),h.allocation_pct);
    const terminal=r.sessions===HOLDOUT_SESSIONS;
    const pass=terminal&&promotionGate(r);
    const {p,meanDailyLogExcess,...descriptive}=compact(r);
    const result=terminal?compact(r):{...descriptive,p:null,meanDailyLogExcess:null};
    await sql()`update research_hypotheses set prospective=${sql().json({...result,terminal,alpha:.0125,requiredSessions:HOLDOUT_SESSIONS} as never)},status=${terminal?(pass?"review_ready":"rejected"):"shadow"},reason=${terminal?(pass?"Cumple umbrales preregistrados; sólo revisión humana, no promoción":"No cumple criterio preregistrado de retorno, riesgo o significancia"):"En observación; sin test intermedio de significancia"},updated_at=now() where id=${h.id} and status='shadow'`;
   }
  }catch(e){await sql()`update research_hypotheses set status='blocked',reason=${String(e).slice(0,500)},updated_at=now() where id=${h.id} and status in ('registered','historical','shadow')`;}
 }
 return {captured,processed:hs.length,historicalAdmission:admission,aiCostUsd:0};
}
