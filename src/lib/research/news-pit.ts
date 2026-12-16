import "server-only";
import {researchSql} from "@/lib/db/research";
import {requireJohnResearchQuota} from "./john-intraday-lab";
import {getNews,getDailyBars,barDate} from "@/lib/integrations/alpaca/data";
import {getCalendar} from "@/lib/integrations/alpaca/trading";
import {nyDate,nyMinutes,addDays,parseHHMM} from "@/lib/calendar/time";
import {digest} from "./john-intraday";
import {outperformanceTest} from "../metrics/significance";
const symbols=["AAPL","MSFT","AMZN","GOOGL","META","NVDA","JPM","XOM","JNJ","WMT","PG","UNH"] as const;
const protocol="benji-news-pit-prospective-v1";
const positive=new Set(["beats","beat","surges","surge","raises","upgrade","upgraded","growth","record","outperform","profit","strong","gains"]);
const negative=new Set(["misses","miss","cuts","downgrade","downgraded","loss","losses","falls","plunges","weak","lawsuit","recall","decline","investigation"]);
const mean=(v:number[])=>v.reduce((a,b)=>a+b,0)/v.length;
export function lexical(headline:string){const words=headline.toLowerCase().match(/[a-z]+/g)??[];return words.reduce((s,w)=>s+(positive.has(w)?1:negative.has(w)?-1:0),0);}
type Feature={symbol:string;momentum:number;newsScore:number;newsCount:number;truncated:boolean;articles:{id:string;created:string;updated:string|null;hash:string;score:number}[]};
type Manifest={protocol:string;pilot:boolean;target:string;cutoff:string;observedAt:string;previousDate:string;features:Feature[];baskets:{momentum:{long:string[];short:string[]};news:{long:string[];short:string[]};combined:{long:string[];short:string[]}};limitations:string[]};
type Settlement={date:string;momentum:{gross:number;base:number;stress:number};news:{gross:number;base:number;stress:number};combined:{gross:number;base:number;stress:number};equalLong:number};
function stable(x:unknown):unknown{if(Array.isArray(x))return x.map(stable);if(x&&typeof x==="object")return Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,stable(v)]));return x;}
const hashManifest=(m:Manifest)=>digest(stable(m));
function baskets(f:Feature[]):Manifest["baskets"]{
 const rank=(key:"momentum"|"newsScore")=>{const a=[...f].sort((a,b)=>a[key]-b[key]||a.symbol.localeCompare(b.symbol));return new Map(a.map(x=>[x.symbol,mean(a.map((y,i)=>y[key]===x[key]?i:-1).filter(i=>i>=0))]));};
 const m=rank("momentum"),n=rank("newsScore");
 const select=(score:(x:Feature)=>number)=>{const a=[...f].sort((a,b)=>score(b)-score(a)||a.symbol.localeCompare(b.symbol));return {long:a.slice(0,3).map(x=>x.symbol),short:a.slice(-3).map(x=>x.symbol)}};
 return {momentum:select(x=>m.get(x.symbol)!),news:new Set(f.map(x=>x.newsScore)).size>1?select(x=>n.get(x.symbol)!):{long:[],short:[]},combined:select(x=>m.get(x.symbol)!+n.get(x.symbol)!)};
}
export async function captureNewsSnapshot(){
 await requireJohnResearchQuota();const db=await researchSql(),start=new Date(),date=nyDate(start),mins=nyMinutes(start);
 const calendar=(await getCalendar(addDays(date,-14),addDays(date,7))).sort((a,b)=>a.date.localeCompare(b.date));
 const target=calendar.find(s=>s.date>date||s.date===date&&mins+30<parseHHMM(s.open));
 if(!target)return {status:"blocked",reason:"No upcoming open"};
 const pilot=process.env.VERCEL_ENV==="preview";if(!pilot&&target.date!==date)return {status:"blocked",reason:"Capture only on target trading day"};
 const [existing]=await db<{snapshot_date:string}[]>`select snapshot_date::text from research.news_pit_snapshots where snapshot_date=${target.date}`;
 if(existing)return {status:"unchanged",date:target.date};
 const prev=calendar.filter(s=>s.date<target.date&&s.date<date||s.date===date&&s.date<target.date&&mins>=parseHHMM(s.close)+20);
 if(prev.length<6)throw Error("No closed calendar history");
 const last=prev.at(-1)!.date,first=prev.at(-6)!.date;
 const data=await getDailyBars([...symbols],first,last+"T23:59:59Z","raw");
 const features:Feature[]=[];
 for(const symbol of symbols){
  const bars=(data[symbol]??[]).filter(b=>barDate(b)>=first&&barDate(b)<=last).sort((a,b)=>a.t.localeCompare(b.t));
  if(bars.length!==6||barDate(bars[0])!==first||barDate(bars.at(-1)!)!==last||bars.some(b=>!Number.isFinite(b.c)||b.c<=0))throw Error("Incomplete past-price control");
  const ns=await getNews({symbols:[symbol],start:new Date(start.getTime()-86400000).toISOString(),end:start.toISOString(),limit:50});
  const seen=new Set<string>(),articles:Feature["articles"]=[];
  for(const a of ns){
   const id=String(a.id),created=Date.parse(a.created_at),updated=a.updated_at?Date.parse(a.updated_at):null;
   if(seen.has(id)||!a.symbols?.includes(symbol)||!a.headline||!Number.isFinite(created)||created>start.getTime()||created<start.getTime()-86400000||updated!==null&&(!Number.isFinite(updated)||updated>start.getTime()))continue;
   seen.add(id);articles.push({id,created:a.created_at,updated:a.updated_at??null,hash:digest(a.headline),score:lexical(a.headline)});
  }
  articles.sort((a,b)=>a.id.localeCompare(b.id));
  features.push({symbol,momentum:bars.at(-1)!.c/bars[0].c-1,newsScore:articles.length?mean(articles.map(a=>a.score)):0,newsCount:articles.length,truncated:ns.length>=50,articles});
 }
 const observed=new Date(),observedDate=nyDate(observed);
 if(observedDate>target.date||observedDate===target.date&&nyMinutes(observed)+15>=parseHHMM(target.open))throw Error("Observation not before target session");
 const manifest:Manifest={protocol,pilot,target:target.date,cutoff:start.toISOString(),observedAt:observed.toISOString(),previousDate:last,features,baskets:baskets(features),limitations:["Prospective captured version only; not historical timestamp reconstruction.","Fixed 12 liquid stocks; lexical English baseline, not LLM sentiment. Equal score ties use symbol order. News coverage bounded to 50 articles per symbol.","Raw prices; corporate actions affecting the prior close-to-close momentum are not separately adjusted. Hypothetical long/short, no borrow verification."]};
 const hash=hashManifest(manifest);
 const [inserted]=await db`insert into research.news_pit_snapshots(snapshot_date,observed_at,source,manifest_hash,features) values(${target.date},${observed.toISOString()},'alpaca:news:prospective',${hash},${db.json(manifest as never)}) on conflict do nothing returning snapshot_date`;
 return {status:inserted?"observed":"unchanged",date:target.date,hash,articles:features.reduce((n,f)=>n+f.newsCount,0),symbols:features.length,aiCostUsd:0};
}
export async function settleNewsSnapshots(){
 await requireJohnResearchQuota();const db=await researchSql(),now=new Date(),date=nyDate(now),mins=nyMinutes(now);
 const rows=await db<{date:string;hash:string;features:Manifest}[]>`select snapshot_date::text date,manifest_hash hash,features from research.news_pit_snapshots where status='observed' and snapshot_date<=${date} order by snapshot_date limit 5`;
 let settled=0;
 for(const row of rows){
  if(hashManifest(row.features)!==row.hash)throw Error("News manifest integrity failed");
  const [session]=await getCalendar(row.date,row.date);
  if(!session||row.date===date&&mins<parseHHMM(session.close)+20)continue;
  const obs=new Date(row.features.observedAt);
  if(nyDate(obs)>row.date||nyDate(obs)===row.date&&nyMinutes(obs)+15>=parseHHMM(session.open))throw Error("Invalid PIT timestamp");
  const data=await getDailyBars([...symbols],row.date,row.date+"T23:59:59Z","raw");
  const ret=new Map<string,number>();
  for(const s of symbols){const bars=(data[s]??[]).filter(b=>barDate(b)===row.date);if(bars.length!==1||!Number.isFinite(bars[0].o)||!Number.isFinite(bars[0].c)||bars[0].o<=0||bars[0].c<=0)throw Error("Incomplete outcome");ret.set(s,bars[0].c/bars[0].o-1)}
  const metric=(b:{long:string[];short:string[]})=>{if(!b.long.length&&!b.short.length)return {gross:0,base:0,stress:0};const l=mean(b.long.map(s=>ret.get(s)!)),sh=mean(b.short.map(s=>ret.get(s)!)),gross=.5*(l-sh);return {gross,base:gross-.001*(2+.5*(l+sh)),stress:gross-.0025*(2+.5*(l+sh))}};
  const result:Settlement={date:row.date,momentum:metric(row.features.baskets.momentum),news:metric(row.features.baskets.news),combined:metric(row.features.baskets.combined),equalLong:mean([...ret.values()])};
  await db`update research.news_pit_snapshots set status='settled',settlement=${db.json(result as never)} where snapshot_date=${row.date} and status='observed' and manifest_hash=${row.hash}`;settled++;
 }
 return {settled};
}
export async function newsResearchState(){
 const db=await researchSql();
 const rows=await db<{date:string;observed_at:string;status:string;articles:number;pilot:boolean;settlement:Settlement|null}[]>`select snapshot_date::text date,observed_at::text,status,coalesce((features->>'pilot')::boolean,false) pilot,(select coalesce(sum((x->>'newsCount')::int),0)::int from jsonb_array_elements(features->'features') x) articles,settlement from research.news_pit_snapshots order by snapshot_date desc limit 252`;
 const ordered=rows.filter(r=>r.status==="settled"&&r.settlement&&!r.pilot).reverse(),ss=ordered.map(r=>r.settlement!);
 const calc=(key:"news"|"combined"|"momentum",cost:"gross"|"base"|"stress")=>ss.length?100*(ss.reduce((v,r)=>v*(1+r[key][cost]),1)-1):null;
 const test=ss.length>=60?outperformanceTest(ss.map(r=>r.combined.base-r.momentum.base)):null;
 return {observed:rows.length,settled:ss.length,latest:rows[0]??null,metrics:{momentum:calc("momentum","base"),news:calc("news","base"),combined:calc("combined","base"),combinedStress:calc("combined","stress")},pExploratory:test?.pValue??null,pilots:rows.filter(r=>r.pilot).length,classification:ss.length>=60?"prospective_exploratory":"insufficient_observations",promotionAllowed:false};
}
