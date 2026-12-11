-- Reliability: incremental sync, deletion records, transactional writes and safer AI quotas.
-- Adds columns, indexes and functions only. No existing data is removed or rewritten.

-- Which tables sync, and the columns that identify a row within one user.
create function public.sync_keys(p_table text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_table
    when 'profiles' then array[]::text[]
    when 'fitness_goals' then array[]::text[]
    when 'training_preferences' then array[]::text[]
    when 'nutrition_settings' then array[]::text[]
    when 'coaching_preferences' then array[]::text[]
    when 'equipment_availability' then array['equipment_key']
    when 'weight_history' then array['recorded_on']
    when 'recovery_logs' then array['logged_on']
    when 'nutrition_logs' then array['client_id']
    when 'meal_plans' then array['client_id']
    when 'custom_foods' then array['client_id']
    when 'hydration_logs' then array['client_id']
    when 'workout_sessions' then array['client_id']
    when 'exercise_sets' then array['client_id']
    when 'user_feedback' then array['client_id']
    when 'workout_plans' then array['client_id']
    when 'training_adjustments' then array['client_id']
    when 'coach_conversations' then array['client_id']
    when 'coach_messages' then array['client_id']
    when 'coach_recommendations' then array['client_id']
    when 'weekly_reports' then array['week_start']
    when 'personal_records' then array['exercise_key', 'record_type']
    when 'achievements' then array['achievement_key']
    when 'daily_activity_summaries' then array['summary_date']
  end
$$;

-- Remembers deletions so other devices can learn about them without downloading everything.
create table public.sync_deletions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  table_name text not null,
  row_key jsonb not null,
  deleted_at timestamptz not null default clock_timestamp(),
  unique (user_id, table_name, row_key)
);
create index sync_deletions_since on public.sync_deletions (user_id, deleted_at);
alter table public.sync_deletions enable row level security;
revoke all on public.sync_deletions from anon, authenticated;
grant select on public.sync_deletions to authenticated;
create policy owner_read on public.sync_deletions for select to authenticated using (user_id = (select auth.uid()));

-- The server's clock is the only one that stamps changes.
create function public.sync_touch() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end $$;

create function public.sync_track() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  source jsonb;
  key_value jsonb;
begin
  source := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  -- Built-in rows have no owner.
  if source ->> 'user_id' is null then return null; end if;
  select coalesce(jsonb_object_agg(k, source -> k), '{}'::jsonb) into key_value
    from unnest(public.sync_keys(tg_table_name)) as k;
  if tg_op = 'DELETE' then
    -- Skip when the whole account is being deleted.
    if exists (select 1 from auth.users where id = (source ->> 'user_id')::uuid) then
      insert into public.sync_deletions (user_id, table_name, row_key)
      values ((source ->> 'user_id')::uuid, tg_table_name, key_value)
      on conflict (user_id, table_name, row_key) do update set deleted_at = clock_timestamp();
    end if;
  else
    delete from public.sync_deletions
      where user_id = (source ->> 'user_id')::uuid and table_name = tg_table_name and row_key = key_value;
  end if;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'fitness_goals', 'training_preferences', 'nutrition_settings', 'coaching_preferences',
    'equipment_availability', 'weight_history', 'recovery_logs', 'nutrition_logs', 'meal_plans', 'custom_foods',
    'hydration_logs', 'workout_sessions', 'exercise_sets', 'user_feedback', 'workout_plans', 'training_adjustments',
    'coach_conversations', 'coach_messages', 'coach_recommendations', 'weekly_reports', 'personal_records',
    'achievements', 'daily_activity_summaries'
  ]
  loop
    execute format('alter table public.%I add column if not exists updated_at timestamptz not null default now()', t);
    execute format('create trigger sync_touch before insert or update on public.%I for each row execute function public.sync_touch()', t);
    execute format('create trigger sync_track after insert or delete on public.%I for each row execute function public.sync_track()', t);
    execute format('create index if not exists %I on public.%I (user_id, updated_at)', t || '_changed', t);
  end loop;
end $$;

-- A point in server time to pull changes from next. Waits for writes already in progress,
-- so nothing stamped before it can appear afterwards.
create function public.sync_cursor() returns timestamptz
language plpgsql security invoker set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  perform pg_advisory_xact_lock(hashtext('sync:' || (select auth.uid())::text));
  return clock_timestamp();
end $$;
revoke all on function public.sync_cursor() from public, anon;
grant execute on function public.sync_cursor() to authenticated;

-- Applies a batch of changes in one transaction: all of it happens or none of it.
-- If any touched row changed after p_since, nothing is written and the device must pull again.
-- Runs with the caller's rights, so row level security still applies.
create function public.sync_apply(p_ops jsonb, p_since timestamptz) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  op jsonb;
  t text;
  keys text[];
  k text;
  condition text;
  payload jsonb;
  columns text;
  updates text;
  target text;
  key_value jsonb;
  stale boolean;
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  if jsonb_array_length(p_ops) > 2000 then raise exception 'too many operations'; end if;
  perform pg_advisory_xact_lock(hashtext('sync:' || (select auth.uid())::text));
  for op in select value from jsonb_array_elements(p_ops) loop
    t := op ->> 'table';
    keys := public.sync_keys(t);
    if keys is null then raise exception 'table cannot be synced'; end if;
    condition := format('user_id = %L', (select auth.uid()));
    key_value := '{}'::jsonb;
    foreach k in array keys loop
      if op -> 'row' ->> k is null then raise exception 'missing key'; end if;
      condition := condition || format(' and %I::text = %L', k, op -> 'row' ->> k);
      key_value := key_value || jsonb_build_object(k, op -> 'row' -> k);
    end loop;
    execute format('select exists (select 1 from public.%I where %s and updated_at > $1)', t, condition) into stale using p_since;
    if stale or exists (select 1 from public.sync_deletions d where d.user_id = (select auth.uid())
        and d.table_name = t and d.row_key = key_value and d.deleted_at > p_since and op ->> 'op' <> 'delete') then
      raise exception 'sync_conflict' using errcode = '40001';
    end if;
    if op ->> 'op' = 'delete' then
      execute format('delete from public.%I where %s', t, condition);
    else
      payload := ((op -> 'row') - 'id' - 'created_at' - 'updated_at') || jsonb_build_object('user_id', (select auth.uid()));
      select string_agg(format('%I', key), ', '), string_agg(format('%I = excluded.%I', key, key), ', ')
        into columns, updates from jsonb_object_keys(payload) as key;
      select string_agg(format('%I', key), ', ') into target from unnest(array['user_id'] || keys) as key;
      execute format(
        'insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) on conflict (%s) do update set %s',
        t, columns, columns, t, target, updates) using payload;
    end if;
  end loop;
end $$;
revoke all on function public.sync_apply(jsonb, timestamptz) from public, anon;
grant execute on function public.sync_apply(jsonb, timestamptz) to authenticated;

-- AI quotas: hold tokens while a request is in flight, and check the shared budget under one lock.
drop function public.ai_reserve_usage(uuid, int, int, bigint, bigint);
create function public.ai_reserve_usage(p_user uuid, p_per_minute int, p_per_day int, p_user_tokens bigint, p_total_tokens bigint, p_reserve bigint default 0)
returns text language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
  month_start date := date_trunc('month', now() at time zone 'utc')::date;
  row_now public.ai_usage_counters;
  fresh_minute boolean;
begin
  perform pg_advisory_xact_lock(hashtext('ai_usage'));
  insert into public.ai_usage_counters (user_id, day) values (p_user, today) on conflict do nothing;
  select * into row_now from public.ai_usage_counters where user_id = p_user and day = today;
  fresh_minute := row_now.minute_start <= now() - interval '1 minute';
  if p_per_minute <= (case when fresh_minute then 0 else row_now.minute_requests end) then return 'minute'; end if;
  if p_per_day <= row_now.requests then return 'day'; end if;
  if p_user_tokens <= (select coalesce(sum(tokens), 0) from public.ai_usage_counters where user_id = p_user and day >= month_start) then return 'user_budget'; end if;
  if p_total_tokens <= (select coalesce(sum(tokens), 0) from public.ai_usage_counters where day >= month_start) then return 'total_budget'; end if;
  update public.ai_usage_counters set
    requests = requests + 1,
    tokens = tokens + greatest(p_reserve, 0),
    minute_requests = case when fresh_minute then 1 else minute_requests + 1 end,
    minute_start = case when fresh_minute then now() else minute_start end
  where user_id = p_user and day = today;
  return 'ok';
end $$;

-- A negative amount releases part of a hold.
create or replace function public.ai_add_tokens(p_user uuid, p_tokens bigint)
returns void language sql security definer set search_path = '' as $$
  insert into public.ai_usage_counters (user_id, day, tokens)
  values (p_user, (now() at time zone 'utc')::date, greatest(p_tokens, 0))
  on conflict (user_id, day) do update set tokens = greatest(public.ai_usage_counters.tokens + p_tokens, 0);
$$;

create index if not exists ai_usage_by_day on public.ai_usage_counters (day);

create or replace function public.ai_purge_expired()
returns void language sql security definer set search_path = '' as $$
  delete from public.coach_messages where sent_on < current_date - 180;
  delete from public.coach_conversations c where c.started_on < current_date - 180
    and not exists (select 1 from public.coach_messages m where m.user_id = c.user_id and m.conversation_client_id = c.client_id);
  delete from public.ai_usage_counters where day < current_date - 400;
  -- Devices that have been away longer than this download everything again.
  delete from public.sync_deletions where deleted_at < now() - interval '90 days';
$$;

revoke all on function public.ai_reserve_usage(uuid, int, int, bigint, bigint, bigint) from public, anon, authenticated;
revoke all on function public.sync_track() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.ai_reserve_usage(uuid, int, int, bigint, bigint, bigint) to service_role;
  end if;
end $$;
