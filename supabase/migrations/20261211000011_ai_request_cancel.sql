-- Stopping a Coach answer. The browser tags each AI request with a random id; "Stop" sends a cancel for that id, and the
-- running Edge Function sees it within about a second and aborts its provider call. A database flag is used because the
-- Supabase gateway does not pass a browser disconnect on to the function, and a cancel may reach a different instance.
-- Holds ids and timestamps only: never a question or an answer. Adds a table and functions; nothing existing changes.

create table public.ai_requests (
  user_id uuid not null references auth.users (id) on delete cascade,
  request_id uuid not null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  primary key (user_id, request_id)
);
create index ai_requests_created on public.ai_requests (created_at);

-- Server only: the Edge Function uses the service role. Users never read or write this table.
alter table public.ai_requests enable row level security;
revoke all on public.ai_requests from anon, authenticated;

-- Registers a request that is about to call the provider. Returns true if it was already cancelled.
create function public.ai_begin_request(p_user uuid, p_request uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  was_cancelled boolean;
begin
  delete from public.ai_requests where user_id = p_user and created_at < now() - interval '1 hour';
  insert into public.ai_requests (user_id, request_id) values (p_user, p_request) on conflict do nothing;
  select cancelled_at is not null into was_cancelled from public.ai_requests where user_id = p_user and request_id = p_request;
  return coalesce(was_cancelled, false);
end $$;

-- Marks a request cancelled, even if it has not started yet. Idempotent. At most 120 new ids a minute per user.
create function public.ai_cancel_request(p_user uuid, p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.ai_requests where user_id = p_user and request_id = p_request) then
    update public.ai_requests set cancelled_at = coalesce(cancelled_at, now()) where user_id = p_user and request_id = p_request;
  elsif (select count(*) from public.ai_requests where user_id = p_user and created_at > now() - interval '1 minute') < 120 then
    insert into public.ai_requests (user_id, request_id, cancelled_at) values (p_user, p_request, now()) on conflict do nothing;
  end if;
end $$;

create function public.ai_request_cancelled(p_user uuid, p_request uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select cancelled_at is not null from public.ai_requests where user_id = p_user and request_id = p_request), false);
$$;

-- The daily retention job also clears anything left over. (Its earlier lines are kept as migration 8 left them.)
create or replace function public.ai_purge_expired()
returns void language sql security definer set search_path = '' as $$
  delete from public.coach_messages where sent_on < current_date - 180;
  delete from public.coach_conversations c where c.started_on < current_date - 180
    and not exists (select 1 from public.coach_messages m where m.user_id = c.user_id and m.conversation_client_id = c.client_id);
  delete from public.ai_usage_counters where day < current_date - 400;
  -- Devices that have been away longer than this download everything again.
  delete from public.sync_deletions where deleted_at < now() - interval '90 days';
  delete from public.ai_requests where created_at < now() - interval '1 day';
$$;

revoke all on function public.ai_begin_request(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ai_cancel_request(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ai_request_cancelled(uuid, uuid) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on public.ai_requests to service_role;
    grant execute on function public.ai_begin_request(uuid, uuid) to service_role;
    grant execute on function public.ai_cancel_request(uuid, uuid) to service_role;
    grant execute on function public.ai_request_cancelled(uuid, uuid) to service_role;
  end if;
end $$;
