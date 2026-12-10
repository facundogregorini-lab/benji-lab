alter table public.training_history_tasks drop constraint training_history_tasks_status_check;
alter table public.training_history_tasks add constraint training_history_tasks_status_check check(status in ('pending','completed','failed','unavailable'));
