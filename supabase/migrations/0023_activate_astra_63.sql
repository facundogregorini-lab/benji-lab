-- Append a configuration version and update only current model references.
-- Keep past analyses, settings, positions, permissions, and cost records intact.
lock table public.settings_versions in share row exclusive mode;

with current_experiment as (
  select id, status from public.experiments
  where status in ('active','paused','draft') order by created_at desc limit 1
), latest as (
  select e.id, s.version, s.config
  from current_experiment e cross join lateral (
    select version, config from public.settings_versions where experiment_id=e.id order by version desc limit 1
  ) s
  where e.status='active'
), next as (
  select id,version,config,
    (case when config->>'model'='gpt-6.2-astra'
          then jsonb_build_object('model','gpt-6.3-astra') else '{}'::jsonb end)
    || (case when config#>>'{research,model}'='gpt-6.2-astra'
          then jsonb_build_object('research',(config->'research')||'{"model":"gpt-6.3-astra"}'::jsonb) else '{}'::jsonb end)
    || (case when jsonb_typeof(config->'agent_profiles')='array'
          then jsonb_build_object('agent_profiles',coalesce((
            select jsonb_agg(p ||
              (case when p->>'model'='gpt-6.2-astra' then '{"model":"gpt-6.3-astra"}'::jsonb else '{}'::jsonb end) ||
              (case when p#>>'{research,model}'='gpt-6.2-astra'
                    then jsonb_build_object('research',(p->'research')||'{"model":"gpt-6.3-astra"}'::jsonb) else '{}'::jsonb end)
              order by ord)
            from jsonb_array_elements(config->'agent_profiles') with ordinality as a(p,ord)
          ), '[]'::jsonb)) else '{}'::jsonb end) as changes
  from latest
), inserted as (
  insert into public.settings_versions (experiment_id,version,config,changed_by,reason)
  select id,version+1,config||changes,'system:astra-63','Astra 6.2 → 6.3; mismas estrategias, riesgo y presupuesto'
  from next where config is distinct from (config||changes)
  returning experiment_id,version,config
)
insert into public.methodology_changes (experiment_id,category,description,before,after,actor)
select i.experiment_id,'model','Astra 6.2 → 6.3 (v'||i.version||')',n.config,i.config,'system:astra-63'
from inserted i join next n on n.id=i.experiment_id;

update public.participants set model='gpt-6.3-astra'
where active and kind='ai_agent' and model='gpt-6.2-astra'
  and experiment_id=(select id from public.experiments where status in ('active','paused','draft') order by created_at desc limit 1)
  and exists (select 1 from public.experiments e where e.id=experiment_id and e.status='active');

update public.technical_agents set model='gpt-6.3-astra' where model='gpt-6.2-astra';
