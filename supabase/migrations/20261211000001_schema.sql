-- FitnessApp core schema. Apply in filename order.

create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  age int not null check (age between 13 and 120),
  sex text not null check (sex in ('female', 'male', 'unspecified')),
  height_cm numeric(5,1) not null check (height_cm between 50 and 280),
  current_weight_kg numeric(6,2) not null check (current_weight_kg between 20 and 400),
  weight_unit text not null check (weight_unit in ('kg', 'lb')),
  rest_seconds int not null check (rest_seconds between 0 and 900),
  sound_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.fitness_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  primary_goal text not null check (primary_goal in ('lose', 'build', 'maintain', 'endurance')),
  target_weight_kg numeric(6,2) check (target_weight_kg between 20 and 400),
  daily_kcal int not null check (daily_kcal between 0 and 20000),
  protein_g int not null check (protein_g between 0 and 2000),
  carbs_g int not null check (carbs_g between 0 and 3000),
  fat_g int not null check (fat_g between 0 and 1000),
  water_ml int not null check (water_ml between 0 and 20000),
  active_minutes int not null check (active_minutes between 0 and 1440),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.physical_measurements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  measured_on date not null,
  kind text not null check (kind in ('waist', 'chest', 'hips', 'thigh', 'arm', 'neck', 'body_fat_pct', 'height')),
  value numeric(7,2) not null check (value > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, measured_on, kind)
);

create table public.training_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  experience text not null check (experience in ('beginner', 'intermediate', 'advanced')),
  training_days int[] not null default '{}' check (training_days <@ array[0,1,2,3,4,5,6]),
  days_per_week int not null check (days_per_week between 0 and 7),
  session_minutes int not null check (session_minutes between 5 and 300),
  location text not null check (location in ('home', 'gym', 'both')),
  intensity text not null check (intensity in ('light', 'moderate', 'hard')),
  diet text not null check (diet in ('any', 'vegetarian', 'eggetarian', 'vegan')),
  equipment_level text not null check (equipment_level in ('gym', 'dumbbells', 'bodyweight')),
  physical_limitations text not null default '' check (char_length(physical_limitations) <= 1000),
  active_plan_key text not null default 'foundation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.equipment_availability (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  equipment_key text not null check (char_length(equipment_key) between 1 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, equipment_key)
);

-- Shared, read-only exercise library
create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  primary_muscles text[] not null default '{}',
  secondary_muscles text[] not null default '{}',
  equipment text not null,
  level text not null check (level in ('beginner', 'intermediate', 'advanced')),
  measure text not null default 'reps' check (measure in ('reps', 'sec', 'min')),
  instructions text[] not null default '{}',
  common_mistakes text[] not null default '{}',
  breathing_guidance text,
  alternative_keys text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.exercise_media (
  id uuid primary key default gen_random_uuid(),
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  view text not null default 'primary' check (view in ('primary', 'front', 'side')),
  video_url text check (video_url ~ '^https://'),
  thumbnail_url text check (thumbnail_url ~ '^https://'),
  source text not null check (source in ('ai_generated', 'professional', 'community')),
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'pending', 'verified', 'rejected')),
  verified_by text,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (exercise_id, view, source)
);

-- user_id null = built-in plan visible to everyone
create table public.workout_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete cascade,
  name text not null,
  description text,
  level text check (level in ('beginner', 'intermediate', 'advanced')),
  sessions_per_week int check (sessions_per_week between 1 and 14),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.workout_plan_exercises (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.workout_plans (id) on delete cascade,
  exercise_id uuid not null references public.exercises (id),
  day_number int not null check (day_number >= 1),
  position int not null check (position >= 0),
  target_sets int not null check (target_sets between 1 and 50),
  target_reps int not null check (target_reps between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (plan_id, day_number, position)
);

-- client_id is generated on the device; the unique constraint makes retries idempotent.
create table public.workout_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  performed_on date not null,
  name text not null,
  plan_key text,
  duration_min int not null check (duration_min between 0 and 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_id)
);

create table public.exercise_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  session_client_id text not null,
  exercise_key text not null references public.exercises (key),
  exercise_order int not null check (exercise_order >= 0),
  set_number int not null check (set_number >= 0),
  weight_kg numeric(7,2) not null check (weight_kg >= 0),
  reps int not null check (reps >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_id),
  foreign key (user_id, session_client_id) references public.workout_sessions (user_id, client_id) on delete cascade
);

create table public.nutrition_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  logged_on date not null,
  meal text not null check (meal in ('Breakfast', 'Lunch', 'Snack', 'Dinner')),
  name text not null,
  serving text not null,
  quantity numeric(6,2) not null check (quantity > 0),
  kcal numeric(9,2) not null check (kcal >= 0),
  protein_g numeric(9,2) not null check (protein_g >= 0),
  carbs_g numeric(9,2) not null check (carbs_g >= 0),
  fat_g numeric(9,2) not null check (fat_g >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_id)
);

create table public.hydration_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  logged_on date not null,
  amount_ml int not null check (amount_ml between 1 and 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_id)
);

create table public.weight_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  recorded_on date not null,
  weight_kg numeric(6,2) not null check (weight_kg between 20 and 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, recorded_on)
);

create table public.recovery_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  logged_on date not null,
  sleep_minutes int check (sleep_minutes between 0 and 1440),
  sleep_quality int check (sleep_quality between 1 and 5),
  soreness int check (soreness between 1 and 5),
  stress int check (stress between 1 and 5),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, logged_on)
);

create table public.personal_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  exercise_id uuid not null references public.exercises (id),
  record_type text not null check (record_type in ('max_weight', 'max_reps', 'max_volume', 'longest_duration')),
  value numeric(10,2) not null check (value >= 0),
  achieved_on date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, exercise_id, record_type)
);

create table public.achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  achievement_key text not null,
  unlocked_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, achievement_key)
);

create table public.ai_training_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  model text not null,
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  input_summary jsonb not null default '{}',
  plan jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id)
);

create table public.ai_recommendations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ai_plan_id uuid,
  category text not null check (category in ('training', 'nutrition', 'recovery', 'hydration')),
  content text not null,
  model text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (user_id, ai_plan_id) references public.ai_training_plans (user_id, id) on delete cascade
);

create table public.user_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  session_client_id text not null,
  difficulty int not null check (difficulty between 1 and 5),
  energy int not null check (energy between 1 and 5),
  fatigue int not null check (fatigue between 1 and 5),
  satisfaction int not null check (satisfaction between 1 and 5),
  has_discomfort boolean not null default false,
  discomfort_notes text not null default '' check (char_length(discomfort_notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_id),
  foreign key (user_id, session_client_id) references public.workout_sessions (user_id, client_id) on delete cascade
);

create table public.daily_activity_summaries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  summary_date date not null,
  active_minutes int not null default 0 check (active_minutes >= 0),
  workouts_completed int not null default 0 check (workouts_completed >= 0),
  kcal_consumed numeric(9,2) not null default 0,
  water_ml int not null default 0 check (water_ml >= 0),
  steps int check (steps >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, summary_date)
);

-- Indexes (unique constraints above already cover user_id-leading lookups)
create index on public.workout_sessions (user_id, performed_on desc);
create index on public.exercise_sets (user_id, session_client_id);
create index on public.exercise_sets (exercise_key);
create index on public.nutrition_logs (user_id, logged_on desc);
create index on public.hydration_logs (user_id, logged_on desc);
create index on public.exercise_media (exercise_id);
create index on public.workout_plans (user_id);
create index on public.workout_plan_exercises (exercise_id);
create index on public.personal_records (exercise_id);
create index on public.ai_training_plans (user_id, created_at desc);
create index on public.ai_recommendations (user_id, created_at desc);
create index on public.user_feedback (user_id, session_client_id);

do $$
declare t text;
begin
  for t in select table_name from information_schema.columns
           where table_schema = 'public' and column_name = 'updated_at'
  loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;
