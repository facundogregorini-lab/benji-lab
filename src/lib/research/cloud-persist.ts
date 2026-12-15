import "server-only";
import {gzipSync,gunzipSync} from "node:zlib";
import {createHash} from "node:crypto";
import {researchSql} from "@/lib/db/research";
import {RESEARCH_PROJECT_ID} from "@/lib/db/research-policy";
import {neonInfrastructure} from "@/lib/infra/neon-usage";
import {getDailyBars} from "@/lib/integrations/alpaca/data";
import {getCalendar} from "@/lib/integrations/alpaca/trading";
import {env} from "@/lib/env";
import {buildCloudDataset,cloudPlan,evaluateCloudDataset,SPY_RANGE} from "./cloud-spy";
import {digest,hypothesisId,validateDataset,type Dataset,type Hypothesis} from "./research-protocol";
import {assertLabTarget,enqueueFamily,processNext,summarizeFamily} from "./durable-queue";
import {BUCKET,getPrivateArchive,putVerifiedArchive} from "./private-archive";
import {deriveNextHypotheses,type DevelopmentEvidence} from "./adaptive-hypotheses";
const sha=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
type Archive={dataset_hash:string;object_key:string;content_sha256:string;calendar_hash:string;bytes:number;sessions:number};
const source="alpaca:sip:daily:all+alpaca:calendar";
export async function persistCloudSpy(round:1|2=1){
 let stage="quota";
 try{
 if(process.env.VERCEL_ENV!=="preview"||env().ALPACA_DATA_FEED_HISTORICAL!=="sip")throw Error("Preview SIP required");
 const infra=await neonInfrastructure(RESEARCH_PROJECT_ID,true);
 if(!infra.allowHistorical)throw Error("Research quota not verified");
 stage="research-connection";
 const db=await researchSql();await assertLabTarget(db);
 // Exact fixed single source/date window. Concurrent invocations may download the same immutable content, not expand the workload.
 stage="manifest-lookup";
 let [archive]=await db<Archive[]>`select dataset_hash,object_key,content_sha256,calendar_hash,bytes,sessions from research.lab_direct_archives where symbol='SPY' and source=${source} and first_date='2016-01-04' and last_date='2026-12-10' order by created_at limit 1`;
 let d:Dataset;
 if(archive){
  stage="archive-read";
  const blob=await getPrivateArchive(archive.object_key);
  if(!blob||blob.length!==archive.bytes||sha(blob)!==archive.content_sha256)throw Error("Stored archive integrity failed");
  d=JSON.parse(gunzipSync(blob,{maxOutputLength:2000000}).toString("utf8")) as Dataset;
  validateDataset(d);
  if(d.sha256!==archive.dataset_hash||digest(d.expectedSessions)!==archive.calendar_hash||d.bars.length!==archive.sessions)throw Error("Stored manifest mismatch");
 }else{
  stage="alpaca-fetch";
  const {start,end}=SPY_RANGE;
  const [raw,cal]=await Promise.all([getDailyBars(["SPY"],start,end+"T23:59:59Z","all"),getCalendar(start,end)]);
  stage="dataset-validation";
  d=buildCloudDataset(raw.SPY??[],cal);
  if(d.expectedSessions[0]!=="2016-01-04"||d.expectedSessions.at(-1)!=="2026-12-10")throw Error("Unexpected coverage boundary");
  const blob=gzipSync(Buffer.from(JSON.stringify(d))),key="spy/daily/"+d.sha256+".json.gz";
  stage="archive-write";
  const contentHash=await putVerifiedArchive(key,blob);
  stage="manifest-write";
  await db`insert into research.lab_direct_archives(dataset_hash,symbol,source,calendar_hash,bucket,object_key,content_sha256,bytes,sessions,first_date,last_date,status,provenance) values(${d.sha256},${d.symbol},${d.source},${digest(d.expectedSessions)},${BUCKET},${key},${contentHash},${blob.length},${d.bars.length},${d.expectedSessions[0]},${d.expectedSessions.at(-1)!},'validated_exploratory',${db.json({priceEndpoint:"Alpaca SIP adjusted daily",calendarEndpoint:"Alpaca calendar",normalization:"cloud-spy-v1",readback:true,limitations:"Separate endpoints from same provider; adjusted data is historical exploratory only, not an independent PIT universe."})}) on conflict do nothing`;
  [archive]=await db<Archive[]>`select dataset_hash,object_key,content_sha256,calendar_hash,bytes,sessions from research.lab_direct_archives where dataset_hash=${d.sha256}`;
  if(!archive||archive.content_sha256!==contentHash)throw Error("Manifest write failed");
 }
 stage="durable-family";
 const plan=cloudPlan(d);
 let [family]=await db<{id:string}[]>`select id from research.lab_families where dataset_hash=${d.sha256} and manifest->>'symbol'='SPY' and manifest->'plan'=${db.json(plan as never)}::jsonb order by registered_at limit 1`;
 if(!family){
  const admitted=await enqueueFamily(db,d,plan);
  if(!admitted.familyId)throw Error("No family admitted");
  family={id:admitted.familyId};
 }
 stage="queue-execution";
 const deadline=Date.now()+35000;
 let processed=0;
 while(processed<40&&Date.now()<deadline){
  const result=await processNext(db,d,family.id);
  if(result.status==="empty")break;
  processed++;
 }
 stage="summary";
 const summary=await summarizeFamily(db,family.id);
 const initialFamily=family.id;
 if(round===2&&summary.status==="exploratory"){
  stage="adaptive-proposals";
  const rows=await db<{hypothesis_id:string;spec:{hypothesis:Hypothesis};status:string;result:{result:{development:DevelopmentEvidence["development"]}}|null}[]>`select hypothesis_id,spec,status,result from research.lab_jobs where family_id=${initialFamily} order by hypothesis_id`;
  const proposals=deriveNextHypotheses(rows.map(r=>({id:r.hypothesis_id,strategy:r.spec.hypothesis.strategy,status:r.status,development:r.result?.result.development??null})),8);
  if(!proposals.length)return {status:"no_new_hypotheses",familyId:initialFamily,aiCostUsd:0,promotionAllowed:false};
  const ids=proposals.map(h=>({id:hypothesisId(h.strategy)}));
  let [nextFamily]=await db<{id:string}[]>`select id from research.lab_families where dataset_hash=${d.sha256} and manifest->>'symbol'='SPY' and manifest->'plan'=${db.json(plan as never)}::jsonb and jsonb_array_length(manifest->'hypotheses')=${ids.length} and manifest->'hypotheses' @> ${db.json(ids)}::jsonb limit 1`;
  if(!nextFamily){
   const result=await enqueueFamily(db,d,plan,proposals);
   if(!result.familyId)throw Error("No adaptive family admitted");
   nextFamily={id:result.familyId};
  }
  let followupProcessed=0;
  const until=Date.now()+20000;
  while(followupProcessed<8&&Date.now()<until){const result=await processNext(db,d,nextFamily.id);if(result.status==="empty")break;followupProcessed++;}
  const nextSummary=await summarizeFamily(db,nextFamily.id);
  const baseSummary=await summarizeFamily(db,initialFamily);
  const [totals]=await db<{completed:number;failed:number;pending:number}[]>`select count(*) filter(where status='completed')::int completed,count(*) filter(where status='failed')::int failed,count(*) filter(where status in ('queued','running'))::int pending from research.lab_jobs where family_id in (${initialFamily},${nextFamily.id})`;
  return {status:nextSummary.status==="pending"?"pending":"completed",round:2,initialFamily,nextFamily:nextFamily.id,followupProcessed,totals,trialCount:baseSummary.status==="exploratory"?baseSummary.trials:null,eligible:nextSummary.status==="exploratory"?nextSummary.evidence.filter(e=>e.status==="completed"&&e.pAdjusted!==null&&e.pAdjusted<.05&&e.riskOk&&(e.excess??0)>0&&(e.stressExcess??0)>0).length:null,aiCostUsd:0,promotionAllowed:false};
 }
 const [counts]=await db<{completed:number;failed:number;pending:number}[]>`select count(*) filter(where status='completed')::int completed,count(*) filter(where status='failed')::int failed,count(*) filter(where status in ('queued','running'))::int pending from research.lab_jobs where family_id=${family.id}`;
 const report=evaluateCloudDataset(d);
 return {status:summary.status==="pending"?"pending":"completed",familyId:family.id,archive:{bytes:archive.bytes,sessions:archive.sessions,contentSha256:archive.content_sha256},counts,processed,report,aiCostUsd:0,promotionAllowed:false};
 }catch(e){const err=e as {code?:unknown;message?:unknown};const code=typeof err.code==="string"&&/^[A-Z0-9_]{1,40}$/.test(err.code)?err.code:null;const msg=typeof err.message==="string"?err.message:"";const safe=/^(Research (storage (read|write) failed: \d+|object storage credentials missing|quota not verified)|Unexpected research storage endpoint|Archive read-back mismatch|Immutable archive mismatch|Unexpected coverage boundary|Stored archive integrity failed|Manifest write failed)$/.test(msg)?msg:null;throw Error("Cloud stage "+stage+(code?" code "+code:"")+(safe?" "+safe:""));}
}
