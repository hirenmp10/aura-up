-- Row Level Security. Every table has RLS enabled; anything not granted here is denied.

do $$
declare t text;
begin
  -- Private tables: owners have full access to their own rows only.
  foreach t in array array[
    'profiles', 'fitness_goals', 'physical_measurements', 'training_preferences',
    'equipment_availability', 'workout_sessions', 'exercise_sets', 'nutrition_logs',
    'hydration_logs', 'weight_history', 'recovery_logs', 'personal_records',
    'achievements', 'user_feedback', 'daily_activity_summaries'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy owner_all on public.%I for all to authenticated
         using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;

  -- AI output is written by trusted server code only; users can read and delete theirs.
  foreach t in array array['ai_training_plans', 'ai_recommendations']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, delete on public.%I to authenticated', t);
    execute format('create policy owner_read on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy owner_delete on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- Shared library: readable by anyone, writable by nobody from the client.
alter table public.exercises enable row level security;
alter table public.exercise_media enable row level security;
revoke all on public.exercises, public.exercise_media from anon, authenticated;
grant select on public.exercises, public.exercise_media to anon, authenticated;
create policy library_read on public.exercises for select to anon, authenticated using (true);
create policy media_read on public.exercise_media for select to anon, authenticated
  using (verification_status <> 'rejected');

-- Plans: built-in ones are public, custom ones are private.
alter table public.workout_plans enable row level security;
alter table public.workout_plan_exercises enable row level security;
revoke all on public.workout_plans, public.workout_plan_exercises from anon, authenticated;
grant select, insert, update, delete on public.workout_plans, public.workout_plan_exercises to authenticated;

create policy plans_read on public.workout_plans for select to authenticated
  using (user_id is null or user_id = (select auth.uid()));
create policy plans_insert on public.workout_plans for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy plans_update on public.workout_plans for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy plans_delete on public.workout_plans for delete to authenticated
  using (user_id = (select auth.uid()));

create policy plan_items_read on public.workout_plan_exercises for select to authenticated
  using (exists (select 1 from public.workout_plans p where p.id = plan_id and (p.user_id is null or p.user_id = (select auth.uid()))));
create policy plan_items_write on public.workout_plan_exercises for all to authenticated
  using (exists (select 1 from public.workout_plans p where p.id = plan_id and p.user_id = (select auth.uid())))
  with check (exists (select 1 from public.workout_plans p where p.id = plan_id and p.user_id = (select auth.uid())));
