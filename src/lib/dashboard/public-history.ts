import "server-only";
import {unstable_cache} from "next/cache";
import {sql} from "@/lib/db";
import {flags} from "@/lib/env";
export type PublicPoint={date:string;benji:number|null;spy:number|null};
export type PublicHistory={points:PublicPoint[];startDate:string|null};
export const publicHistory=unstable_cache(async():Promise<PublicHistory>=>{
 if(!flags.hasDatabase())return {points:[],startDate:null};
 const [exp]=await sql()<{id:string;start_date:string|null}[]>`select id,start_date::text from experiments where not is_mock and owner_user_id is null and status in ('active','paused') order by created_at desc limit 1`;
 if(!exp?.start_date)return {points:[],startDate:null};
 const rows=await sql()<{date:string;benji:number|null;spy:number|null}[]>`
 with closes as (select s.date,s.total_value/nullif(p.initial_capital,0) as benji from portfolio_snapshots s join participants p on p.id=s.participant_id where p.experiment_id=${exp.id} and p.slug='ai-main' and not s.is_mock and s.date>=${exp.start_date}),
 prices as (select date,close as spy from price_bars where symbol='SPY' and adjustment='all' and not is_mock and date>=current_date-interval '400 days')
 select coalesce(c.date,p.date)::text as date,c.benji,p.spy from prices p full join closes c on c.date=p.date order by coalesce(c.date,p.date)`;
 return {startDate:exp.start_date,points:rows.map(r=>({date:r.date,benji:r.benji==null?null:Number(r.benji),spy:r.spy==null?null:Number(r.spy)})).filter(r=>r.spy!=null&&Number.isFinite(r.spy)&&r.spy>0)};
},["public-benji-history-v3"],{revalidate:900});
