/** Research-only reconstruction of missing TTM revenue from as-filed fiscal quarters.
 * Never replaces the original non-null feature. No later filings or segment values. */
import {pointInTime,durationDays,ttmAt,type CompanyFacts,type Fact} from "../integrations/sec/fundamentals";
const concepts=["RevenueFromContractWithCustomerExcludingAssessedTax","Revenues","RevenueFromContractWithCustomerIncludingAssessedTax","SalesRevenueNet","RevenuesNetOfInterestExpense"] as const;
const day=86400000;
const distance=(a:string,b:string)=>Math.abs(Date.parse(a)-Date.parse(b))/day;
const annual=(f:Fact)=>durationDays(f)>=350&&durationDays(f)<=380;
const quarter=(f:Fact)=>durationDays(f)>=80&&durationDays(f)<=100;
const plusDay=(d:string)=>new Date(Date.parse(d)+day).toISOString().slice(0,10);
type TTM={value:number;end:string;filed:string;method:string};
type Recovery={growth:number;current:TTM;prior:TTM;concept:string};
function fourQuarters(facts:Fact[],end:string):TTM|null{
 const qs=facts.filter(quarter);
 const derived:Fact[]=[];
 // Derive an unreported fourth quarter only from an annual total and matching
 // nine-month YTD total with the same start and contiguous fiscal boundary.
 for(const fy of facts.filter(annual)){
  if(!fy.start)continue;
  const ytd=facts.filter(f=>f.start===fy.start&&durationDays(f)>=255&&durationDays(f)<=290&&f.end<fy.end&&distance(f.end,fy.end)>=80&&distance(f.end,fy.end)<=100).sort((a,b)=>b.end.localeCompare(a.end))[0];
  if(ytd&&fy.val>=ytd.val)derived.push({...fy,start:plusDay(ytd.end),val:fy.val-ytd.val,filed:[fy.filed,ytd.filed].sort().at(-1)!});
 }
 const all=[...qs,...derived];
 const picked:Fact[]=[];let target=end;
 for(let i=0;i<4;i++){
  const c=all.filter(f=>f.end===target&&f.start&&f.val>=0).sort((a,b)=>b.filed.localeCompare(a.filed)||Number(derived.includes(a))-Number(derived.includes(b)))[0];
  if(!c)return null;picked.push(c);target=new Date(Date.parse(c.start!)-day).toISOString().slice(0,10);
 }
 if(distance(picked[3].start!,end)<350||distance(picked[3].start!,end)>380)return null;
 return {value:picked.reduce((s,f)=>s+f.val,0),end,filed:picked.map(f=>f.filed).sort().at(-1)!,method:"four_contiguous_fiscal_quarters"};
}
function ttm(facts:Fact[],end:string):TTM|null{return ttmAt(facts,end)??fourQuarters(facts,end);}
export function recoverRevenueGrowth(cf:CompanyFacts,asOf:string):Recovery|null{
 const available=concepts.flatMap(concept=>{
  const raw=cf.facts?.["us-gaap"]?.[concept]?.units?.USD;
  if(!raw?.length)return [];
  const facts=pointInTime(raw,asOf).filter(f=>f.start&&f.end<=asOf&&f.val>=0&&/^(10-[KQ]|20-F|40-F)(\/A)?$/.test(f.form));
  if(!facts.length)return [];
  return [{concept,facts,end:facts.map(f=>f.end).sort().at(-1)!}];
 });
 if(!available.length)return null;
 const end=available.map(a=>a.end).sort().at(-1)!;
 // Current and prior totals must come from one consistent reported revenue concept.
 for(const {concept,facts} of available){
  const currentEnd=facts.filter(f=>distance(f.end,end)<=7).map(f=>f.end).sort().at(-1);if(!currentEnd)continue;
  const current=ttm(facts,currentEnd);if(!current||current.value<0||current.filed>asOf)continue;
  const priorEnds=[...new Set(facts.filter(f=>distance(f.end,currentEnd)>=350&&distance(f.end,currentEnd)<=380).map(f=>f.end))].sort((a,b)=>Math.abs(distance(a,currentEnd)-365)-Math.abs(distance(b,currentEnd)-365));
  for(const priorEnd of priorEnds){const prior=ttm(facts,priorEnd);if(!prior||prior.value<=0||prior.filed>asOf)continue;const growth=current.value/prior.value-1;if(Number.isFinite(growth))return {growth,current,prior,concept};}
 }
 return null;
}
