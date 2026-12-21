-- Private-beta protection. Additive only: no existing table, row, column, policy or function changes.
--
-- 1. An emergency switch for the AI Coach that takes effect on the next request, without a redeploy:
--    Supabase dashboard → Table Editor → ai_settings → set "enabled" to false (and back to true).
--    While it is off the Coach answers offline from the app's own rules; nothing reaches the provider.
-- 2. A request id can reach the provider only once. A re-sent request (double tap, browser retry) is
--    refused before any provider call, so it is never billed twice.

create table public.ai_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  reason text check (reason is null or char_length(reason) <= 200),
  updated_at timestamptz not null default now()
);
insert into public.ai_settings (id) values (true) on conflict do nothing;
alter table public.ai_settings enable row level security;
-- Owner-only: the browser can neither read nor change it.
revoke all on public.ai_settings from public, anon, authenticated;

create function public.ai_settings_touch() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger ai_settings_touch before update on public.ai_settings for each row execute function public.ai_settings_touch();

-- 'new' the first time a request id is seen, 'cancelled' if Stop was pressed first, 'duplicate' otherwise.
create function public.ai_begin_request_once(p_user uuid, p_request uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  inserted int;
  was_cancelled boolean;
begin
  delete from public.ai_requests where user_id = p_user and created_at < now() - interval '1 hour';
  insert into public.ai_requests (user_id, request_id) values (p_user, p_request) on conflict do nothing;
  get diagnostics inserted = row_count;
  if inserted = 1 then return 'new'; end if;
  select cancelled_at is not null into was_cancelled from public.ai_requests where user_id = p_user and request_id = p_request;
  return case when was_cancelled then 'cancelled' else 'duplicate' end;
end $$;
revoke all on function public.ai_begin_request_once(uuid, uuid) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.ai_settings to service_role;
    grant execute on function public.ai_begin_request_once(uuid, uuid) to service_role;
  end if;
end $$;
