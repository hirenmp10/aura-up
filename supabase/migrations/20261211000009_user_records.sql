-- Workout templates, custom exercises, schedules, measurements and challenges.
-- One private table keyed by the app's own ids. Existing data is not changed.

create table public.user_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null check (char_length(client_id) between 1 and 120),
  kind text not null check (kind in ('template', 'exercise', 'scheduled', 'measurement', 'measure_goal', 'soreness', 'challenge')),
  content jsonb not null check (jsonb_typeof(content) = 'object' and octet_length(content::text) <= 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_id)
);

alter table public.user_records enable row level security;
revoke all on public.user_records from anon, authenticated;
grant select, insert, update, delete on public.user_records to authenticated;
create policy owner_all on public.user_records for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create index user_records_changed on public.user_records (user_id, updated_at);
create trigger sync_touch before insert or update on public.user_records for each row execute function public.sync_touch();
create trigger sync_track after insert or delete on public.user_records for each row execute function public.sync_track();

-- Users can now log their own exercises, which are not in the shared library.
alter table public.exercise_sets drop constraint if exists exercise_sets_exercise_key_fkey;
alter table public.exercise_sets add constraint exercise_sets_exercise_key_format check (exercise_key ~ '^[A-Za-z0-9_-]{1,80}$');
alter table public.personal_records drop constraint if exists personal_records_exercise_key_fkey;

create or replace function public.sync_keys(p_table text) returns text[]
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
    when 'user_records' then array['client_id']
  end
$$;
