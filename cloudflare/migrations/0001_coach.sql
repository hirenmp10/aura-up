-- Aura-Up AI gateway on Cloudflare D1 (SQLite). The same rules as the Supabase migrations
-- (ai_consent_records, ai_usage_counters, ai_requests, ai_settings), for a deployment without Supabase.
-- Users are identified only by user_key, the SHA-256 of their lower-cased email: no email, question, answer
-- or fitness data is ever stored here.

create table if not exists ai_consent (
  id integer primary key autoincrement,
  user_key text not null check (length(user_key) = 64),
  version integer not null check (version > 0),
  granted integer not null check (granted in (0, 1)),
  created_at integer not null
);
create index if not exists ai_consent_latest on ai_consent (user_key, id desc);

-- Counts only. minute_start is in milliseconds since 1970; day is the UTC date (YYYY-MM-DD).
create table if not exists ai_usage (
  user_key text not null check (length(user_key) = 64),
  day text not null,
  requests integer not null default 0,
  tokens integer not null default 0,
  minute_start integer not null default 0,
  minute_requests integer not null default 0,
  primary key (user_key, day)
);
create index if not exists ai_usage_day on ai_usage (day);

-- Request ids for Stop and for refusing a re-sent request. Ids and times only; kept for an hour.
create table if not exists ai_requests (
  user_key text not null,
  request_id text not null,
  created_at integer not null,
  cancelled_at integer,
  primary key (user_key, request_id)
);
create index if not exists ai_requests_created on ai_requests (created_at);

-- The owner's emergency switch: set enabled = 0 to answer offline without a redeploy.
create table if not exists ai_settings (
  id integer primary key check (id = 1),
  enabled integer not null default 1 check (enabled in (0, 1)),
  reason text check (reason is null or length(reason) <= 200),
  updated_at integer not null default 0
);
insert or ignore into ai_settings (id) values (1);
