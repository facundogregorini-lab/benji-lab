import {NextResponse} from "next/server";
import {env} from "@/lib/env";
import {getDailyBars} from "@/lib/integrations/alpaca/data";
import {getCalendar} from "@/lib/integrations/alpaca/trading";
import {buildCloudDataset,evaluateCloudDataset,SPY_RANGE} from "@/lib/research/cloud-spy";
export const dynamic="force-dynamic";
export const maxDuration=60;
// Only Vercel's SSO-protected preview. Fixed dates and one symbol. No writes, orders,
// raw licensed data, keys, model calls, or production database access.
export async function GET(){
 if(process.env.VERCEL_ENV!=="preview")return NextResponse.json({error:"not found"},{status:404});
 if(!env().ALPACA_API_KEY_ID||!env().ALPACA_API_SECRET_KEY||env().ALPACA_DATA_FEED_HISTORICAL!=="sip")return NextResponse.json({status:"blocked",reason:"Preview SIP data credentials unavailable"},{status:503});
 try{
  const {start,end}=SPY_RANGE;
  const [bars,calendar]=await Promise.all([getDailyBars(["SPY"],start,end+"T23:59:59Z","all"),getCalendar(start,end)]);
  const dataset=buildCloudDataset(bars.SPY??[],calendar);
  return NextResponse.json({status:"completed",...evaluateCloudDataset(dataset)},{headers:{"Cache-Control":"private, no-store"}});
 }catch{return NextResponse.json({status:"blocked",reason:"Source retrieval, coverage or research validation failed"},{status:503,headers:{"Cache-Control":"no-store"}});}
}
