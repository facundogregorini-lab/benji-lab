import { fetchSeries, MACRO_SERIES } from "@/lib/integrations/fred";
import { ralliesGet } from "@/lib/intelligence/sources/rallies";
import { flags, env } from "@/lib/env";
import { nyDate,addDays } from "@/lib/calendar/time";
const result:Record<string,unknown>={diagnostic:true,orders_sent:0};
async function main(){
 if(!flags.hardKillSwitch()||env().ALLOW_MOCKS!=="false"||!env().FRED_API_KEY||!env().RALLIES_API_KEY)throw Error("unsafe_or_missing_configuration");
 const cutoff=addDays(nyDate(),-1);
 const started=Date.now();
 const checks:Record<string,unknown>={};
 try{
  const payload=await ralliesGet("/arena/funds");
  const list=Array.isArray(payload)?payload:payload&&typeof payload==="object"?Object.values(payload).find(Array.isArray):null;
  checks.rallies_funds={ok:Array.isArray(list)&&list.length>0,count:Array.isArray(list)?list.length:null,fields:list?.[0]&&typeof list[0]==="object"?Object.keys(list[0]).slice(0,20):[]};
 }catch(e){checks.rallies_funds={ok:false,reason:e instanceof Error&&/^Rallies HTTP \d+$/.test(e.message)?e.message:"request_or_schema_failed"};}
 const series=[];
 for(const id of Object.keys(MACRO_SERIES)){
  try{
   const obs=await fetchSeries(id,15,cutoff);
   const latest=obs[0];
   series.push({id,ok:obs.length>0&&obs.every(o=>o.date<=cutoff&&o.realtime_start<=cutoff&&Number.isFinite(o.value)),count:obs.length,date:latest?.date,value:latest?.value,vintage:latest?.realtime_start});
  }catch(e){series.push({id,ok:false,http_status:typeof (e as {status?:number})?.status==="number"?(e as {status:number}).status:null});}
 }
 result.fred={cutoff,series,ok:series.every(s=>s.ok)};
 result.rallies=checks;
 console.log("BENJI_SOURCE_CHECK "+JSON.stringify(result));
 // Free quota is one request per minute. Never issue the second request early.
 await new Promise(resolve=>setTimeout(resolve,Math.max(0,65000-(Date.now()-started))));
 try{
  const payload=await ralliesGet("/retail-intelligence/stocks/AAPL");
  checks.rallies_retail={ok:!!payload&&typeof payload==="object"&&!Array.isArray(payload)&&Object.keys(payload).length>0&&JSON.stringify(payload).length<=16000,fields:payload&&typeof payload==="object"?Object.keys(payload).slice(0,30):[],bytes:JSON.stringify(payload).length};
 }catch(e){checks.rallies_retail={ok:false,reason:e instanceof Error&&/^Rallies HTTP \d+$/.test(e.message)?e.message:"request_or_schema_failed"};}
 result.success=series.every(s=>s.ok)&&Object.values(checks).every(c=>(c as {ok:boolean}).ok);
}
main().catch(()=>{result.success=false;result.reason="configuration_or_validation_failed";}).finally(()=>{console.log("BENJI_SOURCE_VALIDATION "+JSON.stringify(result));if(!result.success)process.exitCode=1;});
