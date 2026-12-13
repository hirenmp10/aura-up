-- Reviews belong to one exercise, view, source and exact asset. Existing rows
-- have no byte identity. Keep rejected rows hidden and require fresh reviews.
alter table public.exercise_media
  add column asset_sha256 text check (asset_sha256 ~ '^[0-9a-f]{64}$'),
  add column license text;

update public.exercise_media
set verification_status = case when verification_status = 'verified' then 'unverified' else verification_status end,
    verified_by = null, verified_at = null
where verification_status = 'verified' or verified_by is not null or verified_at is not null;

alter table public.exercise_media add constraint exercise_media_review_complete check (
  verification_status <> 'verified' or (
    video_url is not null and asset_sha256 is not null
    and nullif(btrim(license), '') is not null
    and nullif(btrim(verified_by), '') is not null and verified_at is not null
  )
);

-- Even a single UPDATE that supplies a new URL and fresh-looking approval
-- must leave the replacement awaiting a separate review.
create function public.reset_exercise_media_review()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' or
    (new.exercise_id, new.view, new.video_url, new.asset_sha256, new.source, new.license)
    is distinct from
    (old.exercise_id, old.view, old.video_url, old.asset_sha256, old.source, old.license)
  then
    if new.verification_status = 'verified' then
      new.verification_status := 'unverified';
    end if;
  end if;
  if new.verification_status <> 'verified' then
    new.verified_by := null;
    new.verified_at := null;
  end if;
  return new;
end $$;

revoke all on function public.reset_exercise_media_review() from public, anon, authenticated;
create trigger exercise_media_review_guard
before insert or update on public.exercise_media
for each row execute function public.reset_exercise_media_review();
