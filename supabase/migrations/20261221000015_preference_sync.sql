-- Preferences that used to stay on one device now sync through user_records:
--   preference:goals      primary and secondary goal choices
--   preference:training   training modes, owned tube ratings and colours, gear, gym days
--   preference:tone       coaching style
--   preference:celebrated milestones already celebrated, so a second device does not repeat them
--   workout_extra:<id>    a workout's own notes, skipped exercises and per-exercise feedback
-- Additive only: no existing row, column, policy or trigger changes. Row-level security,
-- change tracking, deletion tracking, the 20 kB size limit and account-deletion cascade
-- already apply to every user_records row.

alter table public.user_records drop constraint if exists user_records_kind_check;
alter table public.user_records add constraint user_records_kind_check check (kind in (
  'template', 'exercise', 'scheduled', 'measurement', 'measure_goal', 'soreness', 'challenge',
  'preference', 'workout_extra'
));

-- New kinds must use the app's "<kind>:<id>" form, so one record can never stand for another.
alter table public.user_records add constraint user_records_new_kind_id check (
  kind not in ('preference', 'workout_extra') or starts_with(client_id, kind || ':')
);
