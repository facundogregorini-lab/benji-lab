import {digest} from "./research-protocol";
import type {CompanyFacts,Fact} from "../integrations/sec/fundamentals";
export const SAMPLE_ISSUERS=[{symbol:"AAPL",cik:"0000320193"},{symbol:"MSFT",cik:"0000789019"},{symbol:"JNJ",cik:"0000200406"},{symbol:"XOM",cik:"0000034088"}] as const;
const concepts=["Assets","NetIncomeLoss","NetCashProvidedByUsedInOperatingActivities","StockholdersEquity"] as const;
type Concept=typeof concepts[number];
type Sourced={concept:Concept;value:number;filed:string;end:string;start:string|null;accession:string;form:string};
const date=(x:string)=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x));
function eligible(f:Fact,c:Concept,asOf:string){
 if(!date(f.filed)||!date(f.end)||f.filed>=asOf||f.end>f.filed||!Number.isFinite(f.val)||!/^\d{10}-\d{2}-\d{6}$/.test(f.accn)||!["10-K","10-K/A"].includes(f.form))return false;
 if(c==="Assets"||c==="StockholdersEquity")return !f.start;
 if(!f.start||!date(f.start))return false;
 const days=(Date.parse(f.end)-Date.parse(f.start))/86400000;
 return days>=350&&days<=380;
}
function source(cf:CompanyFacts,c:Concept,asOf:string):Sourced|null{
 const facts=(cf.facts?.["us-gaap"]?.[c]?.units?.USD??[]).filter(f=>eligible(f,c,asOf)).sort((a,b)=>b.end.localeCompare(a.end)||b.filed.localeCompare(a.filed)||b.accn.localeCompare(a.accn));
 if(!facts.length)return null;
 const f=facts[0];
 // Don't resolve conflicting same-period filings arbitrarily.
 const ambiguous=facts.some(x=>x.end===f.end&&x.filed===f.filed&&(x.val!==f.val||x.start!==f.start));
 if(ambiguous||Date.parse(asOf)-Date.parse(f.end)>550*86400000)return null;
 return {concept:c,value:f.val,filed:f.filed,end:f.end,start:f.start??null,accession:f.accn,form:f.form};
}
export function buildSecSample(cf:CompanyFacts,issuer:typeof SAMPLE_ISSUERS[number]){
 if(String(cf.cik).padStart(10,"0")!==issuer.cik)throw Error("Issuer identity mismatch");
 const snapshots=[];
 for(let y=2019;y<=2026;y++)for(const suffix of ["01-02","04-01","07-01","10-01"]){
  const asOf=y+"-"+suffix,values=Object.fromEntries(concepts.map(c=>[c,source(cf,c,asOf)]));
  const income=values.NetIncomeLoss,assets=values.Assets;
  const roa=income&&assets&&income.end===assets.end&&assets.value>0?income.value/assets.value:null;
  snapshots.push({asOf,values,roa});
 }
 const payload={protocol:"benji-sec-annual-pit-sample-v1",issuer:issuer.symbol,cik:issuer.cik,source:"SEC companyfacts",snapshots,classification:"exploratory",limitations:["Four fixed surviving issuers, not historical index membership","Annual 10-K facts only; filed date strictly earlier than cutoff, no same-day publication assumption","No independent accession audit or market prediction; no missing value imputation"]};
 return {id:digest(payload),...payload};
}
