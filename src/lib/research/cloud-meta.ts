import "server-only";
import {researchSql} from "@/lib/db/research";
import {RESEARCH_PROJECT_ID,PRODUCTION_PROJECT_ID} from "@/lib/db/research-policy";
import {neonInfrastructure} from "@/lib/infra/neon-usage";
import {allowBudgetControl} from "@/lib/infra/neon-policy";
import {assertLabTarget} from "./durable-queue";
import {decideResearchNext} from "./meta-policy";
import {digest} from "./research-protocol";
import {SAMPLE_ISSUERS} from "./sec-pit-sample";

export async function cloudMetaDecision(){
 if(!["preview","production"].includes(process.env.VERCEL_ENV??""))throw Error("Cloud required");
 const [prod,research]=await Promise.all([neonInfrastructure(PRODUCTION_PROJECT_ID,true),neonInfrastructure(RESEARCH_PROJECT_ID,true)]);
 if(!research.allowHistorical)throw Error("Research quota unsafe");
 const db=await researchSql();await assertLabTarget(db);
 const [[portfolio],samples,[jobs],[pairs],[qlib]]=await Promise.all([
  db<{id:string;trials:number;eligible:number;best_stress_excess:number}[]>`select id,jsonb_array_length(result->'trials') trials,(result->>'eligible')::int eligible,(select max((v->>'stressExcessPct')::float8) from jsonb_array_elements(result->'trials') v) best_stress_excess from research.lab_quant_diagnostics where protocol='benji-persistent-sector-v1' order by created_at desc limit 1`,
  db<{id:string;issuer:string;snapshots:number}[]>`select id,issuer,jsonb_array_length(result->'snapshots') snapshots from research.lab_sec_samples where protocol='benji-sec-annual-pit-sample-v1' order by issuer`,
  db<{completed:number;pending:number}[]>`select count(*) filter(where status='completed')::int completed,count(*) filter(where status in ('queued','running'))::int pending from research.lab_jobs`,
  db<{registered:number}[]>`select count(*)::int registered from research.lab_paired_shadow`,
  db<{id:string}[]>`select id from research.lab_quant_diagnostics where protocol='benji-qlib-sector-ridge-walkforward-v1' order by created_at desc limit 1`
 ]);
 if(!portfolio||!jobs||!pairs||!qlib)throw Error("Required evidence absent");
 const sampleComplete=SAMPLE_ISSUERS.every(s=>samples.some(x=>x.issuer===s.symbol&&x.snapshots===32));
 // A bounded sample is not a verified PIT universe, and infrastructure headroom is not a spend reservation.
 const evidence={portfolioId:portfolio.id,qlibId:qlib.id,trials:portfolio.trials,eligible:portfolio.eligible,bestStressExcess:portfolio.best_stress_excess,pending:jobs.pending,completedSingleAsset:jobs.completed,pairedPaper: pairs.registered,samples,sampleComplete,budgetControlPossible:allowBudgetControl(prod.usage),budgetVerified:false,fundamentalsVerified:false,modelEnabled:process.env.BENJI_RESEARCH_MODEL_ENABLED==="true"};
 const decision=decideResearchNext({...evidence,fundamentalSampleComplete:sampleComplete});
 const protocol="benji-meta-evidence-v1",id=digest({protocol,evidence,decision});
 await db`insert into research.lab_meta_decisions(id,protocol,evidence,decision) values(${id},${protocol},${db.json(evidence as never)},${db.json(decision as never)}) on conflict do nothing`;
 return {status:"completed",id,evidence,decision,aiCostUsd:0,promotionAllowed:false};
}
