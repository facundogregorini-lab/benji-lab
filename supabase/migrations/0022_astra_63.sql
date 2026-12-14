-- Allow the new model without reclassifying historical rows.
alter table public.technical_agents drop constraint if exists technical_agents_model_check,
  add constraint technical_agents_model_check check(model in ('gpt-6.2-astra','gpt-6.3-astra','gpt-6.2-sol'));
alter table public.app_beta_access drop constraint if exists app_beta_access_allowed_model_check,
  add constraint app_beta_access_allowed_model_check check(allowed_model in ('none','gpt-6.2-sol','gpt-6.2-astra','gpt-6.3-astra'));
alter table public.training_ai_reviews drop constraint if exists training_ai_reviews_model_check,
  add constraint training_ai_reviews_model_check check(model in ('gpt-6.2-astra','gpt-6.3-astra','gpt-6.2-sol'));
