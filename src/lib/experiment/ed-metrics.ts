import "server-only";
import {sql} from "@/lib/db";
export type EdMetric={model:string;resolved:string;horizon:number;n:number;sessions:number;accuracy:number;brier:number;up_rate:number;mean_excess:number;selected_n:number;selected_excess_net:number|null;selected_absolute_net:number|null;coverage:number};
export async function edMetrics(){
 // Compare on the identical, matured forecast set. Different resolved versions are not merged.
 return sql()<EdMetric[]>`with matched as (
 select r.model_requested model,coalesce(r.model_resolved,r.model_requested) resolved,r.session_date,p.symbol,p.horizon,p.probability::float8 probability,p.actual_up,p.asset_return::float8 asset_return,p.benchmark_return::float8 benchmark_return
 from ed_predictions p join ed_runs r on r.id=p.run_id join ed_sessions s on s.session_date=r.session_date
 where r.status='completed' and p.scored_at is not null and p.actual_up is not null and s.protocol='ed-v1-relative-open-close'
 and exists(select 1 from ed_runs r2 join ed_predictions p2 on p2.run_id=r2.id where r2.session_date=r.session_date and r2.model_requested<>r.model_requested and r2.status='completed' and p2.symbol=p.symbol and p2.horizon=p.horizon and p2.scored_at is not null)
 ), ranked as (select *,row_number() over(partition by model,resolved,session_date,horizon order by probability desc,symbol) rank from matched),
 daily as (select model,resolved,horizon,session_date,count(*)::int n,avg(case when probability=.5 then .5 when (probability>.5)=actual_up then 1 else 0 end)::float8 accuracy,avg(power(probability-(case when actual_up then 1 else 0 end),2))::float8 brier,avg(case when actual_up then 1 else 0 end)::float8 up_rate,avg(asset_return-benchmark_return)::float8 mean_excess,count(*) filter(where probability>=.55 and rank<=4)::int selected_n,avg(asset_return-benchmark_return-.002) filter(where probability>=.55 and rank<=4)::float8 selected_excess_net,avg(asset_return-.002) filter(where probability>=.55 and rank<=4)::float8 selected_absolute_net from ranked group by model,resolved,horizon,session_date having count(*)=24)
 select model,resolved,horizon,sum(n)::int n,count(*)::int sessions,avg(accuracy)::float8 accuracy,avg(brier)::float8 brier,avg(up_rate)::float8 up_rate,avg(mean_excess)::float8 mean_excess,sum(selected_n)::int selected_n,avg(selected_excess_net)::float8 selected_excess_net,avg(selected_absolute_net)::float8 selected_absolute_net,(count(*) filter(where selected_n>0)::float8/count(*)) coverage
 from daily group by model,resolved,horizon order by horizon,model,resolved`;
}
export async function edAuditSummary(date:string){
 const runs=await sql()`select model_requested,model_resolved,status,cost_usd,session_date::text,finished_at from ed_runs where session_date=${date} order by model_requested`;
 const [counts]=await sql()`select count(*)::int forecasts,count(*) filter(where p.scored_at is not null)::int scored,count(*) filter(where p.end_date<${date}::date and p.scored_at is null)::int overdue from ed_predictions p join ed_runs r on r.id=p.run_id where r.status='completed' and r.session_date<=${date}`;
 return {runs,counts,metrics:await edMetrics(),protocol:"ed-v1-relative-open-close",limitations:"Paired completed 24-stock cohorts; descriptive daily-cluster averages, not independent predictions; no trades, no automatic scaling, no statistical significance claim."};
}
