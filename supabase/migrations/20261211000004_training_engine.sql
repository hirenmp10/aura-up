-- Phase 3: training engine data, exercise metadata and new movements.

alter table public.fitness_goals drop constraint fitness_goals_primary_goal_check;
alter table public.fitness_goals add constraint fitness_goals_primary_goal_check
  check (primary_goal in ('lose', 'build', 'maintain', 'endurance', 'strength', 'mobility', 'bodyweight'));

alter table public.training_preferences
  add column favorite_exercises text[] not null default '{}',
  add column avoided_exercises text[] not null default '{}';

alter table public.recovery_logs
  add column energy int check (energy between 1 and 5),
  add column motivation int check (motivation between 1 and 5),
  add column pain_areas text[] not null default '{}',
  add column red_flag boolean not null default false;

-- Generated weekly schedules live in workout_plans. client_id is the Monday of the week.
alter table public.workout_plans
  add column client_id text,
  add column week_start date,
  add column content jsonb,
  add constraint workout_plans_user_client unique (user_id, client_id);

-- The app identifies exercises by key rather than uuid.
alter table public.personal_records alter column exercise_id drop not null;
alter table public.personal_records
  add column exercise_key text references public.exercises (key),
  add constraint personal_records_user_exercise_key unique (user_id, exercise_key, record_type);

-- Rule-based suggestions and what the user decided. (ai_recommendations stays server-written.)
create table public.training_adjustments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  suggested_on date not null,
  status text not null check (status in ('pending', 'accepted', 'modified', 'rejected')),
  content jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_id)
);
create trigger set_updated_at before update on public.training_adjustments
  for each row execute function public.set_updated_at();
alter table public.training_adjustments enable row level security;
revoke all on public.training_adjustments from anon, authenticated;
grant select, insert, update, delete on public.training_adjustments to authenticated;
create policy owner_all on public.training_adjustments for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

alter table public.exercises
  add column movement_pattern text,
  add column required_equipment text[] not null default '{}',
  add column stressed_areas text[] not null default '{}',
  add column beginner_alternative_key text;

insert into public.exercises (key, name, primary_muscles, secondary_muscles, equipment, level, measure, instructions, common_mistakes, breathing_guidance, alternative_keys, movement_pattern, required_equipment, stressed_areas, beginner_alternative_key) values
  ('bench', 'Barbell Bench Press', array['Chest']::text[], array['Shoulders','Arms']::text[], 'gym', 'intermediate', 'reps', array['Set shoulder blades back and down','Lower the bar to mid-chest with control','Press up while keeping feet planted']::text[], array['Bouncing the bar off the chest']::text[], 'Inhale as you lower, exhale as you press.', array['pushup','incline-db','db-fly','wall-pushup']::text[], 'push_h', array['barbell','bench']::text[], array['shoulder','elbow','wrist']::text[], 'wall-pushup'),
  ('pushup', 'Push-Up', array['Chest']::text[], array['Arms','Core']::text[], 'bodyweight', 'beginner', 'reps', array['Hands just wider than shoulders','Keep a straight line from head to heels','Chest to a fist above the floor']::text[], array['Letting the hips sag']::text[], 'Inhale as you lower, exhale as you press.', array['bench','incline-db','db-fly','wall-pushup']::text[], 'push_h', array[]::text[], array['shoulder','wrist','elbow']::text[], 'wall-pushup'),
  ('incline-db', 'Incline Dumbbell Press', array['Chest']::text[], array['Shoulders','Arms']::text[], 'dumbbells', 'intermediate', 'reps', array['Bench at about 30 degrees','Elbows slightly tucked','Press up and slightly in']::text[], array['Flaring elbows straight out']::text[], 'Inhale as you lower, exhale as you press.', array['bench','pushup','db-fly','wall-pushup']::text[], 'push_h', array['dumbbells','bench']::text[], array['shoulder','elbow']::text[], 'wall-pushup'),
  ('db-fly', 'Dumbbell Fly', array['Chest']::text[], array['Shoulders']::text[], 'dumbbells', 'intermediate', 'reps', array['Soft bend in the elbows','Open wide until you feel a stretch','Squeeze the chest to return']::text[], array['Lowering far past a comfortable stretch']::text[], 'Inhale as you lower, exhale as you press.', array['bench','pushup','incline-db','wall-pushup']::text[], 'push_h', array['dumbbells','bench']::text[], array['shoulder','elbow']::text[], 'wall-pushup'),
  ('deadlift', 'Deadlift', array['Back']::text[], array['Legs','Core']::text[], 'gym', 'advanced', 'reps', array['Bar over mid-foot','Brace and keep a neutral spine','Push the floor away, then lock hips']::text[], array['Rounding the lower back']::text[], 'Brace before moving, exhale as you drive the hips forward.', array['rdl','glute-bridge']::text[], 'hinge', array['barbell']::text[], array['lower_back','hip','knee']::text[], 'glute-bridge'),
  ('lat-pull', 'Lat Pulldown', array['Back']::text[], array['Arms']::text[], 'gym', 'beginner', 'reps', array['Chest tall, slight lean back','Drive elbows to your ribs','Control the way up']::text[], array['Pulling with momentum']::text[], 'Exhale as you pull, inhale as you return.', array['pullup']::text[], 'pull_v', array['cables']::text[], array['shoulder','elbow']::text[], null),
  ('db-row', 'One-Arm Dumbbell Row', array['Back']::text[], array['Arms','Core']::text[], 'dumbbells', 'beginner', 'reps', array['Flat back, one hand on a bench','Pull toward the hip','Avoid rotating the torso']::text[], array['Twisting to lift more']::text[], 'Exhale as you pull, inhale as you return.', array['superman','band-row']::text[], 'pull_h', array['dumbbells','bench']::text[], array['lower_back','elbow']::text[], 'band-row'),
  ('pullup', 'Pull-Up', array['Back']::text[], array['Arms','Core']::text[], 'bodyweight', 'advanced', 'reps', array['Start from a dead hang','Pull chest toward the bar','Lower all the way down']::text[], array['Half range of motion']::text[], 'Exhale as you pull, inhale as you return.', array['lat-pull']::text[], 'pull_v', array['pullup_bar']::text[], array['shoulder','elbow','wrist']::text[], null),
  ('superman', 'Superman Hold', array['Back']::text[], array['Legs']::text[], 'bodyweight', 'beginner', 'sec', array['Lie face down, arms extended','Lift chest and thighs gently','Breathe and hold']::text[], array['Craning the neck up']::text[], 'Exhale as you pull, inhale as you return.', array['db-row','band-row']::text[], 'pull_h', array[]::text[], array['lower_back','neck']::text[], 'band-row'),
  ('squat', 'Barbell Back Squat', array['Legs']::text[], array['Core']::text[], 'gym', 'intermediate', 'reps', array['Brace before you descend','Knees track over toes','Drive up through mid-foot']::text[], array['Knees caving inwards']::text[], 'Inhale and brace on the way down, exhale as you stand.', array['goblet','leg-press','bw-squat']::text[], 'squat', array['barbell']::text[], array['knee','lower_back','hip']::text[], 'bw-squat'),
  ('goblet', 'Goblet Squat', array['Legs']::text[], array['Core']::text[], 'dumbbells', 'beginner', 'reps', array['Hold the weight at your chest','Sit between your hips','Keep heels down']::text[], array['Heels lifting']::text[], 'Inhale and brace on the way down, exhale as you stand.', array['squat','leg-press','bw-squat']::text[], 'squat', array['dumbbells']::text[], array['knee','hip']::text[], 'bw-squat'),
  ('rdl', 'Romanian Deadlift', array['Legs']::text[], array['Back','Core']::text[], 'dumbbells', 'intermediate', 'reps', array['Soft knees, hips travel back','Weights stay close to legs','Squeeze glutes to stand']::text[], array['Squatting instead of hinging']::text[], 'Brace before moving, exhale as you drive the hips forward.', array['deadlift','glute-bridge']::text[], 'hinge', array['dumbbells']::text[], array['lower_back','hip']::text[], 'glute-bridge'),
  ('lunge', 'Walking Lunge', array['Legs']::text[], array['Core']::text[], 'bodyweight', 'beginner', 'reps', array['Long, controlled step','Back knee toward the floor','Stay tall through the torso']::text[], array['Short steps that crowd the front knee']::text[], 'Inhale as you step down, exhale as you rise.', array[]::text[], 'lunge', array[]::text[], array['knee','ankle','hip']::text[], 'bw-squat'),
  ('leg-press', 'Leg Press', array['Legs']::text[], array[]::text[], 'gym', 'beginner', 'reps', array['Feet shoulder width on the platform','Lower until hips stay on the pad','Do not lock knees hard']::text[], array['Locking the knees hard']::text[], 'Inhale and brace on the way down, exhale as you stand.', array['squat','goblet','bw-squat']::text[], 'squat', array['machines']::text[], array['knee']::text[], 'bw-squat'),
  ('bw-squat', 'Bodyweight Squat', array['Legs']::text[], array['Core']::text[], 'bodyweight', 'beginner', 'reps', array['Feet shoulder width','Reach hips back and down','Stand fully at the top']::text[], array['Collapsing the chest']::text[], 'Inhale and brace on the way down, exhale as you stand.', array['squat','goblet','leg-press']::text[], 'squat', array[]::text[], array['knee']::text[], null),
  ('ohp', 'Overhead Press', array['Shoulders']::text[], array['Arms','Core']::text[], 'gym', 'intermediate', 'reps', array['Squeeze glutes and brace','Press in a straight line','Finish with head through']::text[], array['Arching the lower back']::text[], 'Brace, exhale as you press overhead.', array['db-press','pike']::text[], 'push_v', array['barbell']::text[], array['shoulder','lower_back','wrist','neck']::text[], null),
  ('db-press', 'Seated Dumbbell Press', array['Shoulders']::text[], array['Arms']::text[], 'dumbbells', 'beginner', 'reps', array['Back supported','Elbows slightly forward','Press without arching']::text[], array['Arching off the bench']::text[], 'Brace, exhale as you press overhead.', array['ohp','pike']::text[], 'push_v', array['dumbbells','bench']::text[], array['shoulder','neck']::text[], null),
  ('lateral', 'Lateral Raise', array['Shoulders']::text[], array[]::text[], 'dumbbells', 'beginner', 'reps', array['Lead with the elbows','Stop at shoulder height','Lower slowly']::text[], array['Swinging the weights']::text[], 'Exhale as you raise, inhale as you lower.', array[]::text[], 'shoulder_iso', array['dumbbells']::text[], array['shoulder']::text[], null),
  ('pike', 'Pike Push-Up', array['Shoulders']::text[], array['Arms','Core']::text[], 'bodyweight', 'intermediate', 'reps', array['Hips high in an inverted V','Lower head between hands','Press back up']::text[], array['Letting elbows flare wide']::text[], 'Brace, exhale as you press overhead.', array['ohp','db-press']::text[], 'push_v', array[]::text[], array['shoulder','wrist','neck']::text[], null),
  ('curl', 'Dumbbell Curl', array['Arms']::text[], array[]::text[], 'dumbbells', 'beginner', 'reps', array['Elbows pinned to sides','No swinging','Full range both ways']::text[], array['Rocking the torso']::text[], 'Exhale as you lift, inhale as you lower.', array[]::text[], 'elbow_flex', array['dumbbells']::text[], array['elbow','wrist']::text[], null),
  ('pushdown', 'Cable Triceps Pushdown', array['Arms']::text[], array[]::text[], 'gym', 'beginner', 'reps', array['Elbows stay still','Extend fully','Control the return']::text[], array['Elbows drifting forward']::text[], 'Exhale as you straighten the arms.', array['dips']::text[], 'elbow_ext', array['cables']::text[], array['elbow']::text[], null),
  ('dips', 'Bench Dip', array['Arms']::text[], array['Chest']::text[], 'bodyweight', 'beginner', 'reps', array['Hands on bench behind you','Bend elbows to about 90 degrees','Press up smoothly']::text[], array['Dropping too deep']::text[], 'Exhale as you straighten the arms.', array['pushdown']::text[], 'elbow_ext', array['bench']::text[], array['shoulder','elbow','wrist']::text[], null),
  ('plank', 'Plank', array['Core']::text[], array['Shoulders']::text[], 'bodyweight', 'beginner', 'sec', array['Elbows under shoulders','Squeeze glutes','Do not let hips sag']::text[], array['Holding your breath']::text[], 'Breathe steadily; do not hold your breath.', array['deadbug','leg-raise','twist','bird-dog']::text[], 'core', array[]::text[], array['shoulder']::text[], 'deadbug'),
  ('deadbug', 'Dead Bug', array['Core']::text[], array[]::text[], 'bodyweight', 'beginner', 'reps', array['Lower back pressed down','Extend opposite arm and leg','Move slowly']::text[], array['Lower back lifting off the floor']::text[], 'Breathe steadily; do not hold your breath.', array['plank','leg-raise','twist','bird-dog']::text[], 'core', array[]::text[], array[]::text[], 'bird-dog'),
  ('leg-raise', 'Hanging Leg Raise', array['Core']::text[], array['Arms']::text[], 'gym', 'advanced', 'reps', array['Start from a still hang','Curl pelvis up','Avoid swinging']::text[], array['Swinging for height']::text[], 'Breathe steadily; do not hold your breath.', array['plank','deadbug','twist','bird-dog']::text[], 'core', array['pullup_bar']::text[], array['shoulder','lower_back','hip']::text[], 'deadbug'),
  ('twist', 'Russian Twist', array['Core']::text[], array[]::text[], 'bodyweight', 'beginner', 'reps', array['Lean back with a tall chest','Rotate from the ribs','Count each side']::text[], array['Twisting only the arms']::text[], 'Breathe steadily; do not hold your breath.', array['plank','deadbug','leg-raise','bird-dog']::text[], 'core', array[]::text[], array['lower_back']::text[], 'deadbug'),
  ('run', 'Run / Jog', array['Cardio']::text[], array['Legs']::text[], 'bodyweight', 'beginner', 'min', array['Start easy for the first minutes','Relaxed shoulders','Keep a pace you can sustain']::text[], array['Starting too fast']::text[], 'Keep a rhythm you can maintain.', array['cycle','burpee','climber','march']::text[], 'conditioning', array[]::text[], array['knee','ankle','hip']::text[], 'march'),
  ('cycle', 'Stationary Cycle', array['Cardio']::text[], array['Legs']::text[], 'gym', 'beginner', 'min', array['Saddle at hip height','Smooth pedal circles','Adjust resistance gradually']::text[], array['Saddle set too low']::text[], 'Keep a rhythm you can maintain.', array['run','burpee','climber','march']::text[], 'conditioning', array['cardio']::text[], array[]::text[], 'march'),
  ('burpee', 'Burpee', array['Cardio']::text[], array['Legs','Chest']::text[], 'bodyweight', 'intermediate', 'reps', array['Hands down, jump back','Return feet under hips','Stand and hop']::text[], array['Landing with stiff knees']::text[], 'Keep a rhythm you can maintain.', array['run','cycle','climber','march']::text[], 'conditioning', array[]::text[], array['knee','ankle','wrist','shoulder','lower_back']::text[], 'march'),
  ('climber', 'Mountain Climber', array['Cardio']::text[], array['Core']::text[], 'bodyweight', 'beginner', 'sec', array['Strong plank position','Drive knees alternately','Keep hips level']::text[], array['Bouncing the hips']::text[], 'Keep a rhythm you can maintain.', array['run','cycle','burpee','march']::text[], 'conditioning', array[]::text[], array['wrist','shoulder']::text[], 'march'),
  ('march', 'Brisk March', array['Cardio']::text[], array['Legs']::text[], 'bodyweight', 'beginner', 'min', array['Stand tall','Swing arms naturally','Pick a pace where you can still talk']::text[], array['Slouching']::text[], 'Keep a rhythm you can maintain.', array['run','cycle','burpee','climber']::text[], 'conditioning', array[]::text[], array[]::text[], null),
  ('glute-bridge', 'Glute Bridge', array['Legs']::text[], array['Core']::text[], 'bodyweight', 'beginner', 'reps', array['Lie on your back, knees bent','Press through heels to lift hips','Pause, then lower slowly']::text[], array['Arching the lower back at the top']::text[], 'Brace before moving, exhale as you drive the hips forward.', array['deadlift','rdl']::text[], 'hinge', array[]::text[], array[]::text[], null),
  ('wall-pushup', 'Wall Push-Up', array['Chest']::text[], array['Arms']::text[], 'bodyweight', 'beginner', 'reps', array['Hands on a wall at chest height','Keep body straight','Bend elbows, then press away']::text[], array['Bending at the hips']::text[], 'Inhale as you lower, exhale as you press.', array['bench','pushup','incline-db','db-fly']::text[], 'push_h', array[]::text[], array[]::text[], 'pushup'),
  ('band-row', 'Resistance Band Row', array['Back']::text[], array['Arms']::text[], 'bodyweight', 'beginner', 'reps', array['Anchor the band securely','Pull elbows past your ribs','Return with control']::text[], array['Shrugging the shoulders']::text[], 'Exhale as you pull, inhale as you return.', array['db-row','superman']::text[], 'pull_h', array['bands']::text[], array['elbow']::text[], 'superman'),
  ('bird-dog', 'Bird Dog', array['Core']::text[], array['Back']::text[], 'bodyweight', 'beginner', 'reps', array['Start on hands and knees','Reach opposite arm and leg','Keep hips level']::text[], array['Rotating the hips']::text[], 'Breathe steadily; do not hold your breath.', array['plank','deadbug','leg-raise','twist']::text[], 'core', array[]::text[], array[]::text[], 'deadbug'),
  ('cat-cow', 'Cat-Cow', array['Mobility']::text[], array['Back']::text[], 'bodyweight', 'beginner', 'sec', array['On hands and knees','Slowly round, then arch your back','Move with your breath']::text[], array['Rushing the movement']::text[], 'Slow breaths; relax further on each exhale.', array['hip-flexor','hamstring','t-rotation','childs-pose']::text[], 'mobility', array[]::text[], array['wrist']::text[], null),
  ('hip-flexor', 'Half-Kneeling Hip Stretch', array['Mobility']::text[], array['Legs']::text[], 'bodyweight', 'beginner', 'sec', array['Kneel on one knee, pad it if needed','Tuck your pelvis','Shift forward gently; swap sides']::text[], array['Arching the lower back']::text[], 'Slow breaths; relax further on each exhale.', array['cat-cow','hamstring','t-rotation','childs-pose']::text[], 'mobility', array[]::text[], array['knee']::text[], null),
  ('hamstring', 'Seated Hamstring Stretch', array['Mobility']::text[], array['Legs']::text[], 'bodyweight', 'beginner', 'sec', array['Sit with one leg extended','Hinge forward with a long back','Stop at a mild stretch']::text[], array['Rounding to reach further']::text[], 'Slow breaths; relax further on each exhale.', array['cat-cow','hip-flexor','t-rotation','childs-pose']::text[], 'mobility', array[]::text[], array[]::text[], null),
  ('t-rotation', 'Side-Lying Rotation', array['Mobility']::text[], array['Back']::text[], 'bodyweight', 'beginner', 'sec', array['Lie on your side, knees bent','Open the top arm across','Follow your hand with your eyes']::text[], array['Forcing the range']::text[], 'Slow breaths; relax further on each exhale.', array['cat-cow','hip-flexor','hamstring','childs-pose']::text[], 'mobility', array[]::text[], array[]::text[], null),
  ('childs-pose', 'Child''s Pose', array['Mobility']::text[], array['Back']::text[], 'bodyweight', 'beginner', 'sec', array['Sit hips toward heels','Reach arms forward','Breathe slowly']::text[], array['Forcing hips down']::text[], 'Slow breaths; relax further on each exhale.', array['cat-cow','hip-flexor','hamstring','t-rotation']::text[], 'mobility', array[]::text[], array['knee']::text[], null),
  ('doorway', 'Doorway Chest Stretch', array['Mobility']::text[], array['Chest']::text[], 'bodyweight', 'beginner', 'sec', array['Forearm on the door frame','Step through gently','Hold without bouncing']::text[], array['Pushing into pain']::text[], 'Slow breaths; relax further on each exhale.', array['cat-cow','hip-flexor','hamstring','t-rotation']::text[], 'mobility', array[]::text[], array['shoulder']::text[], null)
on conflict (key) do update set
  name = excluded.name,
  primary_muscles = excluded.primary_muscles,
  secondary_muscles = excluded.secondary_muscles,
  equipment = excluded.equipment,
  level = excluded.level,
  measure = excluded.measure,
  instructions = excluded.instructions,
  common_mistakes = excluded.common_mistakes,
  breathing_guidance = excluded.breathing_guidance,
  alternative_keys = excluded.alternative_keys,
  movement_pattern = excluded.movement_pattern,
  required_equipment = excluded.required_equipment,
  stressed_areas = excluded.stressed_areas,
  beginner_alternative_key = excluded.beginner_alternative_key;
