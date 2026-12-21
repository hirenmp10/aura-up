# Rollback procedure (hosted beta)

Every step below is a click in a provider's own dashboard or a GitHub screen. No terminal is needed.
Nothing here deletes user data.

## 0. First, stop the AI Coach if it is misbehaving (seconds, no redeploy)

Supabase dashboard → your project → **Table Editor** → table `ai_settings` → set `enabled` to **false** → Save.
The next Coach question is answered offline from the app's own rules; nothing reaches the AI provider.
Set it back to **true** to resume. (Migration 16; tested in `tests/beta-protection.test.ts`.)

A slower alternative that also works: GitHub → Settings → Environments → `hosted` → variable `AI_ENABLED` = `false`,
then run a backend deploy.

## 1. The website (Cloudflare Pages) — instant

Cloudflare dashboard → **Workers & Pages** → `aura-up` → **Deployments** → pick the last good deployment →
**⋯ → Rollback to this deployment**. The previous build is served at once; the database is untouched.

The app after migration 15 and 16 still works with an older website build, because both migrations only add
(a wider `kind` check, a new table and new functions). An older build simply does not use them.

## 2. The Edge Functions (Coach, account deletion)

Redeploy the last good commit:

1. GitHub → **Code** → **Commits** on the branch you deployed from → copy the last good commit's link.
2. Ask Claude: “roll back the backend to commit `<sha>`”. Claude pushes that commit to `deploy/hosted` with
   `[deploy backend]` after your approval. The workflow re-applies migrations (nothing new to apply) and deploys the
   older functions.

The functions check the database's capabilities and fall back safely: if `ai_begin_request_once` is missing the
older Stop check is used, and if `ai_settings` cannot be read the AI counts as paused (it fails closed).

## 3. The database

Migrations are add-only and are **not** rolled back. No migration in this project drops or rewrites data, so
rolling back the website or functions never needs a database change.

If a migration fails during a deploy, the workflow stops before the website is published (the `frontend` job needs
`backend` to succeed), so users keep the build that matches the database.

Supabase Free has **no automatic backups**. Users can export their own data at any time
(Profile → “Export my data”). Do not put database dumps into GitHub: this repository is public, and
workflow artifacts are visible to any signed-in GitHub user.

## 4. Auth settings and the friends list

- The deploy workflow never removes allowlisted emails and never replaces SMTP settings set in the dashboard.
- To revoke a friend: Supabase → Table Editor → `signup_allowlist` → delete the row (existing accounts stay; delete
  the account under Authentication → Users if needed).
- To close sign-up entirely: Supabase → Authentication → Sign In / Providers → turn off “Allow new users to sign up”.

## 5. After any rollback

Ask Claude to re-run the dry run (push to `deploy/hosted` without a marker) and read the plan: it lists what the next
real deploy would change before anything is written.
