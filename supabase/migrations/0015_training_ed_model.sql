create or replace function public.training_ed_walkforward(p_cutoff date)
returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
with spy as materialized (
 select date,open::float8 o,close::float8 c,row_number() over(order by date)::int seq
 from price_bars where symbol='SPY' and adjustment='all' and not is_mock and date<=p_cutoff and open>0 and close>0
), bars as materialized (
 select p.symbol,p.date,s.seq,p.open::float8 o,p.close::float8 c,
 lag(p.close::float8,1) over w c1,lag(p.close::float8,6) over w c6,
 lag(p.close::float8,21) over w c21,lag(p.close::float8,61) over w c61,
 lag(s.seq,61) over w seq61, s.c/s.o-1 bm
 from price_bars p join spy s using(date)
 where p.adjustment='all' and not p.is_mock and p.symbol<>'SPY' and p.close>0 and p.open>0
 window w as(partition by p.symbol order by p.date)
), features as materialized (
 select symbol,date,seq,c1/c6-1 m5,c1/c21-1 m20,c1/c61-1 m60,c/o-1 ret,bm,
 case when c/o-1>bm then 1.0::float8 else 0.0::float8 end y
 from bars where seq61=seq-61 and c6>0 and c21>0 and c61>0
), ranks as materialized (
 select *,percent_rank() over(partition by date order by m5)-.5 x5,
 percent_rank() over(partition by date order by m20)-.5 x20,
 percent_rank() over(partition by date order by m60)-.5 x60
 from features
), daily as (
 select seq,date,count(*)::float8 n,sum(y) sy,
 sum(x5) sx5,sum(x20) sx20,sum(x60) sx60,
 sum(x5*x5) ss5,sum(x20*x20) ss20,sum(x60*x60) ss60,
 sum(x5*y) xy5,sum(x20*y) xy20,sum(x60*y) xy60
 from ranks group by seq,date having count(*)>=100
), past as (
 select *,count(*) over w train_days,sum(n) over w tn,sum(sy) over w ty,
 sum(sx5) over w tx5,sum(sx20) over w tx20,sum(sx60) over w tx60,
 sum(ss5) over w ts5,sum(ss20) over w ts20,sum(ss60) over w ts60,
 sum(xy5) over w txy5,sum(xy20) over w txy20,sum(xy60) over w txy60
 from daily window w as(order by seq rows between unbounded preceding and 1 preceding)
), coeff as (
 select *,ty/tn base,
 (txy5-tx5*ty/tn)/(ts5-tx5*tx5/tn+0.01*tn) b5,
 (txy20-tx20*ty/tn)/(ts20-tx20*tx20/tn+0.01*tn) b20,
 (txy60-tx60*ty/tn)/(ts60-tx60*tx60/tn+0.01*tn) b60
 from past where train_days>=100 and tn>0
), predictions as materialized (
 select r.*,c.train_days,c.tn,c.base,c.b5,c.b20,c.b60,
 greatest(.01,least(.99,c.base+(c.b5*(r.x5-c.tx5/c.tn)+c.b20*(r.x20-c.tx20/c.tn)+c.b60*(r.x60-c.tx60/c.tn))/3)) p
 from ranks r join coeff c using(seq,date)
), ranked as (
 select *,row_number() over(partition by date order by p desc,symbol) choice
 from predictions
), outcomes as (
 select date,max(train_days)::int train_days,max(tn)::int train_rows,count(*)::int n,
 avg(case when p=.5 then .5 when (p>.5)=(y=1) then 1 else 0 end)::float8 accuracy,
 avg(power(p-y,2)) brier,avg(power(base-y,2)) base_brier,avg(y) up_rate,
 count(*) filter(where p>=.55 and choice<=4)::int selected,
 avg(ret-bm-.002) filter(where p>=.55 and choice<=4) net_excess,
 avg(ret-.002) filter(where p>=.55 and choice<=4) net_absolute,
 max(b5) b5,max(b20) b20,max(b60) b60,max(base) base
 from ranked group by date
)
select jsonb_build_object(
 'protocol','ed-price-rank-walkforward-v1','source','price_bars / adjusted all / existing symbol coverage',
 'cutoff',p_cutoff,'first_test',min(date),'last_test',max(date),
 'test_sessions',count(*),'test_predictions',coalesce(sum(n),0),
 'first_train_sessions',min(train_days),'last_train_sessions',max(train_days),
 'accuracy',avg(accuracy),'brier',avg(brier),'base_brier',avg(base_brier),'up_rate',avg(up_rate),
 'selected_signals',coalesce(sum(selected),0),'active_sessions',count(*) filter(where selected>0),
 'mean_net_excess',avg(net_excess),'mean_net_absolute',avg(net_absolute),
 'last_coefficients',(select jsonb_build_object('base',base,'m5',b5,'m20',b20,'m60',b60) from outcomes order by date desc limit 1),
 'daily',coalesce(jsonb_agg(to_jsonb(outcomes) order by date),'[]'::jsonb),
 'limitations',jsonb_build_array('Universe is current available symbols, not historical S&P membership; survivorship bias.','Price-only features: 5/20/60-session returns through prior close, cross-sectional ranks, expanding ridge univariate ensemble.','100 completed training dates before first forecast; each test day refits only on earlier dates.','One-session relative return from open to close; adjusted OHLC, hypothetical 20 bps round trip, no fills or portfolio overlap.','Daily-cluster descriptive metrics; no independent-observation significance claim. No tuning on test results.'))
from outcomes;
$$;
revoke execute on function public.training_ed_walkforward(date) from public;
