import "server-only";
import {sql} from "@/lib/db";
import {addDays} from "@/lib/calendar/time";
type TechnicalRow={strategy:string;name:string;frequency:string|null;monitoring_enabled:boolean|null;ai_enabled:boolean|null;initial_cash:string;cash:string;shares:string;mark_price:string|null;last_mark_at:string|null;start_date:string;signal:string|null;ai_status:string|null;action:string|null;bar_end:string|null;fills:number;cost:number};
export async function loadTechnicalOverview(includePaused=false){
 const rows=await sql()<TechnicalRow[]>`select b.strategy,coalesce(a.name,case b.strategy when 'sma200' then 'Control SMA 200' when 'spy' then 'SPY · control paper' else b.strategy end) name,a.frequency,a.monitoring_enabled,a.ai_enabled,b.initial_cash,b.cash,b.shares,b.mark_price,b.last_mark_at::text,(b.started_at at time zone 'America/New_York')::date::text start_date,r.signal,r.ai_status,r.ai_decision->>'action' action,r.bar_end::text,(select count(*)::int from public.technical_paper_fills f where f.strategy=b.strategy) fills,coalesce((select sum(cost_usd)::float8 from public.technical_runs rr where rr.agent_id=b.strategy),0) cost from public.technical_paper_books b left join public.technical_agents a on a.id=b.strategy left join lateral (select signal,ai_status,ai_decision,bar_end from public.technical_runs where agent_id=b.strategy order by bar_end desc,created_at desc limit 1) r on true where a.monitoring_enabled or (${includePaused} and a.id is not null) or b.strategy in ('sma200','spy') order by case b.strategy when 'john' then 0 when 'aurora' then 1 when 'sma200' then 2 when 'spy' then 3 else 4 end,b.strategy`;
 const marks=await sql()< {strategy:string;date:string;value:string}[]>`select distinct on (strategy,(bar_end at time zone 'America/New_York')::date) strategy,(bar_end at time zone 'America/New_York')::date::text date,value from public.technical_paper_marks order by strategy,(bar_end at time zone 'America/New_York')::date,bar_end desc`;
 const colors=["#00a888","#b47ce1","#d28e05","#8b91a0","#e76624","#3c9db8"];
 return rows.map((r,i)=>{
  const capital=Number(r.initial_cash),value=Number(r.cash)+Number(r.shares)*Number(r.mark_price??0);
  const actual=marks.filter(m=>m.strategy===r.strategy).map(m=>({date:m.date,index:Number(m.value)/capital}));
  const points=actual.length?[{date:addDays(r.start_date,-1),index:1},...actual]:[];
  return {...r,key:"tech-"+r.strategy,color:colors[i%colors.length],value,capital,returnPct:r.last_mark_at?value/capital-1:null,points};
 });
}
