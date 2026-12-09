-- Row Level Security
-- El servidor accede con la conexión directa (rol propietario, omite RLS) y sólo después de verificar
-- la sesión. RLS protege el acceso vía PostgREST con la clave anon/authenticated: sólo lectura y sólo
-- para correos registrados en app_admins. Ninguna política de escritura: toda escritura pasa por el servidor.

do $$
declare
  t text;
  has_auth boolean := exists (select 1 from pg_namespace where nspname = 'auth');
begin
  for t in
    select tablename from pg_tables where schemaname = 'public'
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;

  if has_auth then
    execute $f$
      create or replace function public.is_app_admin() returns boolean
      language sql stable security definer set search_path = public as $b$
        select exists (
          select 1 from public.app_admins a
          where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
        )
      $b$
    $f$;

    for t in
      select tablename from pg_tables
      where schemaname = 'public' and tablename not in ('app_admins','schema_migrations','data_cache','error_logs')
    loop
      execute format('drop policy if exists admin_read on public.%I', t);
      execute format('create policy admin_read on public.%I for select to authenticated using (public.is_app_admin())', t);
    end loop;

    revoke all on public.app_admins from anon, authenticated;
    revoke all on public.data_cache from anon, authenticated;
    revoke all on public.error_logs from anon, authenticated;
  end if;
end $$;
