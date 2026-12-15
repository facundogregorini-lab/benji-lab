import {NextResponse} from "next/server";
import {researchSql} from "@/lib/db/research";
import {RESEARCH_PROJECT_ID} from "@/lib/db/research-policy";
import {neonInfrastructure} from "@/lib/infra/neon-usage";
import {fetchCompanyFacts} from "@/lib/integrations/sec/edgar";
import {buildSecSample,SAMPLE_ISSUERS} from "@/lib/research/sec-pit-sample";
import {assertLabTarget} from "@/lib/research/durable-queue";
import {digest} from "@/lib/research/research-protocol";
export const dynamic="force-dynamic";
export const maxDuration=90;
export async function GET(req:Request){
 const run=new URL(req.url).searchParams.get("run"),issuer=SAMPLE_ISSUERS.find(x=>x.symbol===run);
 if(process.env.VERCEL_ENV!=="preview"||!issuer)return NextResponse.json({error:"not found"},{status:404});
 try{
  if(!(await neonInfrastructure(RESEARCH_PROJECT_ID,true)).allowHistorical)throw Error("Research quota unavailable");
  const db=await researchSql();await assertLabTarget(db);
  const protocol="benji-sec-annual-pit-sample-v1";
  let [prior]=await db<{result:ReturnType<typeof buildSecSample>}[]>`select result from research.lab_sec_samples where protocol=${protocol} and cik=${issuer.cik}`;
  let reused=true;
  if(!prior){
   const cf=await fetchCompanyFacts(issuer.cik),result=buildSecSample(cf,issuer);
   if(!result.snapshots.some(s=>s.values.Assets&&s.values.NetIncomeLoss))throw Error("No usable SEC facts");
   await db`insert into research.lab_sec_samples(id,protocol,issuer,cik,content_sha256,result) values(${result.id},${protocol},${issuer.symbol},${issuer.cik},${digest(cf)},${db.json(result as never)}) on conflict do nothing`;
   [prior]=await db<{result:ReturnType<typeof buildSecSample>}[]>`select result from research.lab_sec_samples where protocol=${protocol} and cik=${issuer.cik}`;reused=false;
  }
  if(!prior)throw Error("Sample not persisted");
  const r=prior.result;
  return NextResponse.json({status:"completed",issuer:r.issuer,cik:r.cik,snapshots:r.snapshots.length,usableROA:r.snapshots.filter(x=>x.roa!==null).length,availableFacts:r.snapshots.reduce((n,x)=>n+Object.values(x.values).filter(Boolean).length,0),id:r.id,reused,classification:r.classification,promotionAllowed:false,aiCostUsd:0},{headers:{"Cache-Control":"private, no-store"}});
 }catch{return NextResponse.json({status:"blocked",reason:"SEC fetch, provenance or persistence failed"},{status:503,headers:{"Cache-Control":"no-store"}});}
}
