-- Sign in with Google sessions (Sprint 10). The cookie holds a random token; only its SHA-256 is stored.
-- The email is kept with the session so the invite list can be re-checked on every request; it is deleted
-- with the session (sign-out, expiry, "sign everyone out").
create table if not exists auth_sessions (
  id_hash text primary key check (length(id_hash) = 64),
  user_key text not null check (length(user_key) = 64),
  email text not null check (length(email) <= 254),
  created_at integer not null,
  expires_at integer not null,
  last_seen integer not null
);
create index if not exists auth_sessions_user on auth_sessions (user_key);
create index if not exists auth_sessions_expires on auth_sessions (expires_at);
