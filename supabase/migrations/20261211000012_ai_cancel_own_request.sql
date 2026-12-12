-- Serialize registration and Stop for one owner, including the new-ID limit.
-- The lock lasts only for the database transaction, never the provider call.
-- CREATE OR REPLACE preserves the server-only grants from migration 11.
create or replace function public.ai_begin_request(p_user uuid, p_request uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ai_requests:' || p_user::text, 0));
  delete from public.ai_requests where user_id = p_user and created_at < now() - interval '1 hour';
  insert into public.ai_requests (user_id, request_id) values (p_user, p_request)
    on conflict (user_id, request_id) do nothing;
  return public.ai_request_cancelled(p_user, p_request);
end $$;

create or replace function public.ai_cancel_request(p_user uuid, p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ai_requests:' || p_user::text, 0));
  -- Existing requests remain cancellable even at the cap.
  if not exists (select 1 from public.ai_requests where user_id = p_user and request_id = p_request)
     and (select count(*) from public.ai_requests where user_id = p_user and created_at > now() - interval '1 minute') >= 120 then
    return;
  end if;

  insert into public.ai_requests as r (user_id, request_id, cancelled_at)
    values (p_user, p_request, now())
    on conflict (user_id, request_id) do update set cancelled_at = excluded.cancelled_at
    where r.cancelled_at is null;
end $$;

-- PostgREST authenticates this request independently of the busy Coach function.
-- No caller-supplied owner, request contents or existence information.
create function public.ai_cancel_own_request(p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_request is null then
    raise exception 'request id required' using errcode = '22004';
  end if;
  perform public.ai_cancel_request(owner_id, p_request);
end $$;

revoke all on function public.ai_cancel_own_request(uuid) from public, anon;
do $$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    revoke all on function public.ai_cancel_own_request(uuid) from service_role;
  end if;
end $$;
grant execute on function public.ai_cancel_own_request(uuid) to authenticated;
