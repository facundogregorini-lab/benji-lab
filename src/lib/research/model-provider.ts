import "server-only";
import OpenAI from "openai";
import {sql} from "@/lib/db";
import {researchSql} from "@/lib/db/research";
import {getCurrentExperiment,getConfig,aiCostForMonth} from "@/lib/data/repo";
import {env} from "@/lib/env";
import {neonInfrastructure} from "@/lib/infra/neon-usage";
import {allowBudgetControl} from "@/lib/infra/neon-policy";
import {PRODUCTION_PROJECT_ID,RESEARCH_PROJECT_ID} from "@/lib/db/research-policy";
import {withBudgetAdmission} from "@/lib/agent/budget-reservation";
import {costUsd,worstCaseCallCost} from "@/lib/agent/pricing";
import {pricingFor} from "@/lib/experiment/analysis";
import {monthOf,nyDate} from "@/lib/calendar/time";
import {buildResearchBrief,acceptModelProposals,type Finding} from "./model-planner";
import {digest,hypothesisId,type Hypothesis} from "./research-protocol";
import {calculateResearchReserve} from "./shared-budget";
const protocol="benji-autonomous-proposals-v1";
const models=[{model:"gpt-6.2-sol",cap:.25},{model:"gpt-6.3-astra",cap:.75}] as const;
type Evidence={hypothesis_id:string;spec:{hypothesis:Hypothesis};status:string;result:{result:{excess:number;stressExcess:number;p:number|null}}|null};
type Prior={status:string;review:{proposals:Hypothesis[]}|null};
const schema={type:"object",additionalProperties:false,required:["proposals"],properties:{proposals:{type:"array",items:{type:"object",additionalProperties:false,required:["strategy","reason"],properties:{strategy:{anyOf:[
 {type:"object",additionalProperties:false,required:["kind","lookback"],properties:{kind:{type:"string",enum:["trend","momentum"]},lookback:{type:"integer"}}},
 {type:"object",additionalProperties:false,required:["kind","lookback","entryPct"],properties:{kind:{type:"string",enum:["mean_reversion","regime"]},lookback:{type:"integer"},entryPct:{type:"integer"}}}
]},reason:{type:"string"}}}}}};
// Manual, explicit opt-in only. Existing production ledger is used for small cost reservations,
// never for historical data. No paid calls when quota, pricing, data, or budget are unverified.
export async function runBenjiModelPlan(familyId:string){
 if(process.env.BENJI_RESEARCH_MODEL_ENABLED!=="true"||!/^[a-f0-9]{64}$/.test(familyId))return {status:"blocked",reason:"Disabled or invalid family"};
 const infra=await Promise.all([neonInfrastructure(PRODUCTION_PROJECT_ID,true),neonInfrastructure(RESEARCH_PROJECT_ID,true)]);
 if(!allowBudgetControl(infra[0].usage)||!infra[1].allowHistorical)return {status:"blocked",reason:"Operational budget ledger or research quota unsafe"};
 const db=await researchSql();
 const [ready]=await db<{ok:boolean}[]>`select (exists(select 1 from research.lab_families f join research.lab_data_manifests m on m.dataset_hash=f.dataset_hash and m.symbol=f.manifest->>'symbol' and m.source=f.manifest->>'source' join research.dataset_inventory i on i.dataset=m.inventory_dataset and i.status='verified' where f.id=${familyId}) or exists(select 1 from research.lab_families f join research.lab_direct_archives a on a.dataset_hash=f.dataset_hash and a.symbol=f.manifest->>'symbol' and a.source=f.manifest->>'source' and a.status='validated_exploratory' where f.id=${familyId})) and not exists(select 1 from research.lab_jobs where family_id=${familyId} and status in ('queued','running')) as ok`;
 if(!ready?.ok)return {status:"blocked",reason:"No completed research family or verified dataset"};
 const rows=await db<Evidence[]>`select hypothesis_id,spec,status,result from research.lab_jobs where family_id=${familyId} order by hypothesis_id limit 100`;
 if(!rows.length)return {status:"blocked",reason:"No findings"};
 const findings:Finding[]=rows.map(r=>({hypothesisId:r.hypothesis_id,strategy:r.spec.hypothesis.strategy,status:r.status,excess:r.result?.result.excess??null,stressExcess:r.result?.result.stressExcess??null,pAdjusted:null}));
 const brief=buildResearchBrief(findings),prior=rows.map(r=>r.hypothesis_id);
 const key=env().OPENAI_API_KEY;if(!key)return {status:"blocked",reason:"Provider unavailable"};
 const client=new OpenAI({apiKey:key,maxRetries:0,timeout:90000});
 let proposed:Hypothesis[]=[];
 for(const {model,cap} of models){
  const isReview=model==="gpt-6.3-astra";
  if(isReview&&!proposed.length)return {status:"completed",proposals:[]};
  const input=JSON.stringify({brief:brief.input,proposals:isReview?proposed:[]});
  const instructions=brief.instructions+(isReview?" Critically review the Sol candidates. Return only an unchanged subset of those candidate strategies (no new strategy). Reject weak or duplicate proposals.":"");
  const evidenceHash=digest({familyId,model,input,instructions});
  const [previous]=await sql()<Prior[]>`select status,review from training_ai_reviews where model=${model} and protocol=${protocol} and evidence_hash=${evidenceHash}`;
  if(previous){
   if(previous.status!=="completed"||!previous.review)return {status:"blocked",reason:"Prior submission not completed; no retry"};
   proposed=previous.review.proposals;continue;
  }
  const p=pricingFor(model),maxOutput=2000,format={type:"json_schema" as const,name:"benji_proposals",schema,strict:true};
  const count=await client.responses.inputTokens.count({model,instructions,input,text:{format}});
  const reserve=worstCaseCallCost(count.input_tokens,maxOutput,p);
  if(!Number.isFinite(reserve)||reserve<=0||reserve>cap)return {status:"blocked",reason:"Preflight cap"};
  const month=monthOf(nyDate(new Date()));
  const id=await withBudgetAdmission(async()=>sql().begin(async tx=>{
   await tx`select pg_advisory_xact_lock(62511016)`;
   const experiment=await getCurrentExperiment();if(!experiment)return null;
   const {config}=await getConfig(experiment.id);
   const [settings]=await tx<{enabled:boolean;benchy:boolean;monthly:number;initial:number;set_cap:number;benji_monthly:number}[]>`select enabled,benchy_enabled benchy,monthly_ai_budget_usd::float8 monthly,initial_ai_budget_usd::float8 initial,benchy_set_budget_usd::float8 set_cap,benchy_monthly_budget_usd::float8 benji_monthly from training_settings where id`;
   if(!settings?.enabled||!settings.benchy)return null;
   const [busy]=await tx<{busy:boolean}[]>`select exists(select 1 from agent_runs where status='running') or exists(select 1 from job_runs where status='running' and started_at>now()-interval '20 minutes') busy`;
   if(busy?.busy)return null;
   const [lab]=await tx<{month:number;research:number;set_spent:number;lifetime:number}[]>`select coalesce(sum(greatest(coalesce(actual_cost_usd,0),reserved_usd)) filter(where to_char(started_at at time zone 'America/New_York','YYYY-MM')=${month}),0)::float8 as "month",coalesce(sum(greatest(coalesce(actual_cost_usd,0),reserved_usd)) filter(where protocol in ('john-intraday-astra-v1','benji-factor-discovery-astra-v1',${protocol}) and to_char(started_at at time zone 'America/New_York','YYYY-MM')=${month}),0)::float8 research,coalesce(sum(greatest(coalesce(actual_cost_usd,0),reserved_usd)) filter(where protocol=${protocol} and evidence->>'familyId'=${familyId}),0)::float8 set_spent,coalesce(sum(greatest(coalesce(actual_cost_usd,0),reserved_usd)),0)::float8 lifetime from training_ai_reviews`;
   const [train]=await tx<{month:number;total:number}[]>`select coalesce(sum(ai_cost_usd) filter(where to_char(started_at at time zone 'America/New_York','YYYY-MM')=${month}),0)::float8 as "month",coalesce(sum(ai_cost_usd),0)::float8 total from training_runs`;
   const [other]=await tx<{audits:number;ed:number}[]>`select coalesce((select sum(cost_usd) from benchy_audits where to_char(audit_date,'YYYY-MM')=${month}),0)::float8 audits,coalesce((select sum(cost_usd) from ed_runs where to_char(session_date,'YYYY-MM')=${month}),0)::float8 ed`;
   if(!lab||!train||!other)return null;
   const globalSpent=await aiCostForMonth(month);
   const admission=calculateResearchReserve({globalCap:config.budget.monthly_limit_usd,globalSpent,trainingMonthlyCap:settings.monthly,trainingMonthlySpent:lab.month+train.month+other.ed,trainingLifetimeCap:settings.initial,trainingLifetimeSpent:lab.lifetime+train.total,benjiMonthlyCap:settings.benji_monthly,benjiMonthlySpent:other.audits+lab.research,researchMonthlySpent:lab.research,setCap:Math.min(config.budget.max_run_cost_usd,settings.set_cap),setSpent:lab.set_spent,worstCaseUsd:reserve});
   if(!admission.allowed)return null;
   const [r]=await tx<{id:string}[]>`insert into training_ai_reviews(model,protocol,evidence_hash,evidence,status,reserved_usd) values(${model},${protocol},${evidenceHash},${sql().json({familyId,briefHash:brief.hash})},'running',${reserve}) on conflict do nothing returning id`;
   return r?.id??null;
  }));
  if(!id)return {status:"blocked",reason:"Shared budget admission or existing reservation"};
  let actual:number|null=null,responseId:string|null=null;
  try{
   const resp=await client.responses.create({model,instructions,input,text:{format},reasoning:{effort:isReview?"max":"low"},max_output_tokens:maxOutput,store:false});
   responseId=resp.id;
   if(resp.usage)actual=costUsd({input_tokens:resp.usage.input_tokens,cached_tokens:resp.usage.input_tokens_details?.cached_tokens??0,cache_write_tokens:0,output_tokens:resp.usage.output_tokens,reasoning_tokens:resp.usage.output_tokens_details?.reasoning_tokens??0},p);
   if(actual===null||actual>reserve||resp.status!=="completed")throw Error("Unverified provider completion/cost");
   const accepted=acceptModelProposals(JSON.parse(resp.output_text),prior,brief.input.maxProposals);
   if(isReview&&accepted.some(a=>!proposed.some(b=>hypothesisId(a.strategy)===hypothesisId(b.strategy))))throw Error("Reviewer introduced new candidate");
   proposed=accepted;
   await sql()`update training_ai_reviews set status='completed',actual_cost_usd=${actual},response_id=${responseId},review=${sql().json({proposals:proposed} as never)},finished_at=now() where id=${id} and status='running'`;
  }catch(e){
   await sql()`update training_ai_reviews set status='failed',actual_cost_usd=${actual},response_id=${responseId},error=${String(e).slice(0,300)},finished_at=now() where id=${id} and status='running'`;
   return {status:"blocked",reason:"Provider submission failed or ambiguous; reserve retained, no retry"};
  }
 }
 return {status:"completed",proposals:proposed};
}
