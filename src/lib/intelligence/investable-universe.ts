import type { UniverseResult } from "@/lib/integrations/ssga/universe";
import type { AlpacaAsset } from "@/lib/integrations/alpaca/trading";

export function filterInvestableUniverse(raw: UniverseResult, assets: AlpacaAsset[]) {
  const catalog = new Map(assets.map(a=>[a.symbol.toUpperCase(),a]));
  if(catalog.size < 500) throw new Error("Incomplete broker asset catalog");
  const excluded = raw.members.flatMap(m=>{
    const a=catalog.get(m.symbol);
    return a?.status==="active" && a.tradable===true ? [] : [{symbol:m.symbol,reason:!a?"not_in_active_catalog":"not_tradable"}];
  });
  const reject=new Set(excluded.map(x=>x.symbol));
  const members=raw.members.filter(m=>!reject.has(m.symbol));
  const unique=new Set(members.map(m=>m.symbol));
  const sectors=new Set(members.map(m=>m.sector));
  if(members.length<490||members.length>510||unique.size!==members.length||sectors.size!==11||excluded.length+raw.unmatched.length>10) throw new Error("Universe coverage outside expected bounds");
  return {...raw,members,excluded,sourceUrls:[...raw.sourceUrls,"https://paper-api.alpaca.markets/v2/assets?status=active&asset_class=us_equity"]};
}
