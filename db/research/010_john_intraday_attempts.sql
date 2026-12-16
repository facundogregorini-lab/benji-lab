-- Research only. Preserve failed deterministic ingestion attempts; no retry of model submissions.
do $$ begin
 if not exists (select 1 from research.identity where singleton and project_id='proud-mode-49586991' and source_project_id='wild-dawn-17467669' and schema_version=1) then raise exception 'Wrong research target'; end if;
end $$;
alter table research.john_intraday_runs add column if not exists attempts jsonb not null default '[]'::jsonb;
