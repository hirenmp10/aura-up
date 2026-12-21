-- Friends-only sign-up for the hosted app.
-- Supabase Auth calls public.hook_friends_only before it creates a user, but only
-- where the "Before User Created" hook is switched on: the hosted project, set
-- by the deploy workflow. It is off locally (supabase/config.toml), so local
-- sign-up is unchanged. With the hook on, only emails in the allowlist can make
-- an account, and an empty allowlist lets nobody in.
-- The browser cannot read or change the allowlist: RLS has no policy for anon
-- or authenticated users. The owner manages it through the deploy workflow or
-- the dashboard.

create table public.signup_allowlist (
  email text primary key
    check (email = lower(btrim(email)) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  added_at timestamptz not null default now()
);
alter table public.signup_allowlist enable row level security;
revoke all on public.signup_allowlist from public, anon, authenticated;

create function public.hook_friends_only(event jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if exists (
    select 1 from public.signup_allowlist
    where email = lower(btrim(coalesce(event->'user'->>'email', '')))
  ) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', 'Aura-Up is invite-only. Ask the person who shared it with you to add your email.'
  ));
end $$;
revoke execute on function public.hook_friends_only(jsonb) from public, anon, authenticated;

-- Supabase Auth runs hooks as supabase_auth_admin. That role exists in every
-- Supabase project, but not in the plain Postgres used by the unit tests.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant usage on schema public to supabase_auth_admin;
    grant execute on function public.hook_friends_only(jsonb) to supabase_auth_admin;
    grant select on public.signup_allowlist to supabase_auth_admin;
    create policy "auth service reads the allowlist" on public.signup_allowlist
      for select to supabase_auth_admin using (true);
  end if;
end $$;
