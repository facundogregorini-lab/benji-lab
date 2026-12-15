import "server-only";
import {gzipSync,gunzipSync} from "node:zlib";
import {createHash} from "node:crypto";
import {researchSql} from "@/lib/db/research";
import {RESEARCH_PROJECT_ID} from "@/lib/db/research-policy";
import {neonInfrastructure} from "@/lib/infra/neon-usage";
import {getDailyBars} from "@/lib/integrations/alpaca/data";
import {getCalendar} from "@/lib/integrations/alpaca/trading";
import {env} from "@/lib/env";
import {assertLabTarget} from "./durable-queue";
import {getPrivateArchive,putVerifiedArchive} from "./private-archive";
import {normalizePanel,PANEL_SYMBOLS,PANEL_RANGE,type SectorPanel} from "./sector-panel";
import {digest} from "./research-protocol";
const sha=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
type Archive={id:string;object_key:string;content_sha256:string;calendar_hash:string;bytes:number;sessions:number;observations:number};
export async function loadCloudSectorPanel(){
 if(process.env.VERCEL_ENV!=="preview"||env().ALPACA_DATA_FEED_HISTORICAL!=="sip")throw Error("Preview SIP required");
 const infra=await neonInfrastructure(RESEARCH_PROJECT_ID,true);if(!infra.allowHistorical)throw Error("Research quota blocked");
 const db=await researchSql();await assertLabTarget(db);
 let [a]=await db<Archive[]>`select id,object_key,content_sha256,calendar_hash,bytes,sessions,observations from research.lab_panel_archives where first_date='2019-01-02' and last_date='2026-12-10' order by created_at limit 1`;
 let reused=true;
 if(!a){
  reused=false;const {start,end}=PANEL_RANGE;
  const [data,calendar]=await Promise.all([getDailyBars([...PANEL_SYMBOLS],start,end+"T23:59:59Z","all"),getCalendar(start,end)]);
  const p=normalizePanel(data,calendar),blob=gzipSync(Buffer.from(JSON.stringify(p))),key="sectors/daily/"+p.id+".json.gz";
  const content=await putVerifiedArchive(key,blob);
  await db`insert into research.lab_panel_archives(id,object_key,content_sha256,calendar_hash,bytes,symbols,first_date,last_date,sessions,observations,provenance) values(${p.id},${key},${content},${digest(p.dates)},${blob.length},${db.json(p.symbols)},${p.dates[0]},${p.dates.at(-1)!},${p.dates.length},${p.dates.length*p.symbols.length},${db.json({protocol:p.protocol,source:p.source,classification:p.classification,limitation:"Fixed 11 sector ETFs plus SPY, not historical S&P membership; provider adjustments not independent PIT verification."})}) on conflict do nothing`;
  [a]=await db<Archive[]>`select id,object_key,content_sha256,calendar_hash,bytes,sessions,observations from research.lab_panel_archives where id=${p.id}`;
 }
 if(!a)throw Error("No panel manifest");
 const read=await getPrivateArchive(a.object_key);if(!read||read.length!==a.bytes||sha(read)!==a.content_sha256)throw Error("Archive integrity failed");
 const panel=JSON.parse(gunzipSync(read,{maxOutputLength:10000000}).toString("utf8")) as SectorPanel;
 const {id,...payload}=panel;
 if(id!==a.id||digest(payload)!==a.id||digest(panel.dates)!==a.calendar_hash||panel.dates.length!==a.sessions||panel.symbols.length*panel.dates.length!==a.observations)throw Error("Panel manifest mismatch");
 return {panel,archive:a,reused};
}
export async function cloudSectorPanel(){
 const {panel,archive:a,reused}=await loadCloudSectorPanel(),id=panel.id;
 return {status:"completed",id,contentSha256:a.content_sha256,symbols:panel.symbols,sessions:a.sessions,observations:a.observations,bytes:a.bytes,first:panel.dates[0],last:panel.dates.at(-1),reused,classification:panel.classification,promotionAllowed:false,aiCostUsd:0};
}
