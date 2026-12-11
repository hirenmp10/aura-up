-- AI coach: conversations, memory, weekly reports, consent records and usage limits.

create table public.coaching_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  personalise boolean not null default true,
  memory jsonb not null default '[]' check (jsonb_typeof(memory) = 'array' and pg_column_size(memory) < 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.coach_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  title text not null check (char_length(title) <= 80),
  started_on date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_id)
);

create table public.coach_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  conversation_client_id text not null,
  sent_on date not null,
  content jsonb not null check (pg_column_size(content) < 40000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_id),
  -- A message can only join a conversation owned by the same user.
  foreign key (user_id, conversation_client_id) references public.coach_conversations (user_id, client_id) on delete cascade
);
create index coach_messages_conversation on public.coach_messages (user_id, conversation_client_id);

create table public.coach_recommendations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  decided_on date not null,
  content jsonb not null check (pg_column_size(content) < 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_id)
);

create table public.weekly_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  week_start date not null,
  content jsonb not null check (pg_column_size(content) < 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, week_start)
);

-- Append-only: the newest record is the user's current choice.
create table public.ai_consent_records (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  version int not null check (version > 0),
  granted boolean not null,
  created_at timestamptz not null default now()
);
create index ai_consent_latest on public.ai_consent_records (user_id, id desc);

-- Counts only; no question or answer text is ever stored here.
create table public.ai_usage_counters (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  requests int not null default 0,
  tokens bigint not null default 0,
  minute_start timestamptz not null default now(),
  minute_requests int not null default 0,
  primary key (user_id, day)
);

do $$
declare t text;
begin
  foreach t in array array['coaching_preferences', 'coach_conversations', 'coach_messages', 'coach_recommendations', 'weekly_reports']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy owner_all on public.%I for all to authenticated
         using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

alter table public.ai_consent_records enable row level security;
revoke all on public.ai_consent_records from anon, authenticated;
grant select, insert on public.ai_consent_records to authenticated;
create policy consent_read on public.ai_consent_records for select to authenticated using (user_id = (select auth.uid()));
create policy consent_add on public.ai_consent_records for insert to authenticated with check (user_id = (select auth.uid()));

-- Users can see their usage but never change it.
alter table public.ai_usage_counters enable row level security;
revoke all on public.ai_usage_counters from anon, authenticated;
grant select on public.ai_usage_counters to authenticated;
create policy usage_read on public.ai_usage_counters for select to authenticated using (user_id = (select auth.uid()));

-- Atomically checks every limit and counts one request. Called by the Edge Function only.
create function public.ai_reserve_usage(p_user uuid, p_per_minute int, p_per_day int, p_user_tokens bigint, p_total_tokens bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
  month_start date := date_trunc('month', now() at time zone 'utc')::date;
  row_now public.ai_usage_counters;
  fresh_minute boolean;
begin
  perform pg_advisory_xact_lock(hashtext(p_user::text));
  insert into public.ai_usage_counters (user_id, day) values (p_user, today) on conflict do nothing;
  select * into row_now from public.ai_usage_counters where user_id = p_user and day = today;
  fresh_minute := row_now.minute_start <= now() - interval '1 minute';
  if p_per_minute <= (case when fresh_minute then 0 else row_now.minute_requests end) then return 'minute'; end if;
  if p_per_day <= row_now.requests then return 'day'; end if;
  if p_user_tokens <= (select coalesce(sum(tokens), 0) from public.ai_usage_counters where user_id = p_user and day >= month_start) then return 'user_budget'; end if;
  if p_total_tokens <= (select coalesce(sum(tokens), 0) from public.ai_usage_counters where day >= month_start) then return 'total_budget'; end if;
  update public.ai_usage_counters set
    requests = requests + 1,
    minute_requests = case when fresh_minute then 1 else minute_requests + 1 end,
    minute_start = case when fresh_minute then now() else minute_start end
  where user_id = p_user and day = today;
  return 'ok';
end $$;

create function public.ai_add_tokens(p_user uuid, p_tokens bigint)
returns void language sql security definer set search_path = '' as $$
  insert into public.ai_usage_counters (user_id, day, tokens)
  values (p_user, (now() at time zone 'utc')::date, greatest(p_tokens, 0))
  on conflict (user_id, day) do update set tokens = public.ai_usage_counters.tokens + excluded.tokens;
$$;

-- Retention. Schedule daily (see PROJECT_HANDOVER.md).
create function public.ai_purge_expired()
returns void language sql security definer set search_path = '' as $$
  delete from public.coach_messages where sent_on < current_date - 180;
  delete from public.coach_conversations c where c.started_on < current_date - 180
    and not exists (select 1 from public.coach_messages m where m.user_id = c.user_id and m.conversation_client_id = c.client_id);
  delete from public.ai_usage_counters where day < current_date - 400;
$$;

revoke all on function public.ai_reserve_usage(uuid, int, int, bigint, bigint) from public, anon, authenticated;
revoke all on function public.ai_add_tokens(uuid, bigint) from public, anon, authenticated;
revoke all on function public.ai_purge_expired() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.ai_consent_records to service_role;
    grant execute on function public.ai_reserve_usage(uuid, int, int, bigint, bigint) to service_role;
    grant execute on function public.ai_add_tokens(uuid, bigint) to service_role;
    grant execute on function public.ai_purge_expired() to service_role;
  end if;
end $$;
