# Sprint 04: hosting Aura-Up for friends (free tier)

**Status: prepared, not deployed.** No hosted resource has been created or changed. The deploy workflow exists but has not run.

Sources were read on 2026-12-20:
- Supabase pricing, custom SMTP and Auth Hooks docs;
- Cloudflare Pages limits, "Serving Pages" and Direct Upload docs.

Brevo's SMTP, sender and pricing pages (help.brevo.com, brevo.com/pricing) were read on 2026-12-20. Resend's limits come from third-party summaries; check them on resend.com before choosing it.

## Recommended setup: $0 a month

```
Friends' phones ──HTTPS──▶ Cloudflare Pages  (the app: static files, https://<name>.pages.dev)
                      └──▶ Supabase Free     (login, database with RLS, Edge Functions coach + account)
                                  └──▶ AI provider (optional: Groq free tier, or Anthropic paid)
```

| Piece | Choice | Why | Free-tier limits that matter |
| --- | --- | --- | --- |
| App | **Cloudflare Pages** | Serves from the root of its own domain, which the app needs: the service worker, media and manifest use `/…` paths. Deep links such as `/progress` fall back to `index.html` automatically. | 500 builds a month; 20 000 files and 25 MiB per file (the build is 80 files, 23 MB). Static requests are unlimited. |
| Login, data, Coach gateway | **Supabase Free** | Already the app's backend. RLS, migrations and both functions are tested locally and in CI. | **Pauses after 1 week of inactivity** (you restore it in the dashboard; data is kept). 500 MB database, 5 GB egress, 50 000 monthly users, 2 active free projects, **no automatic backups**. |
| Who can join | **Friends-only allowlist** (migration 14 + Auth hook) | Only emails you list can create an account; everyone else sees "Aura-Up is invite-only…". Tested against the real Supabase Auth locally. | The "Before User Created" hook is available on the Free plan. |
| Confirmation emails | **Custom SMTP** (your choice, below) | Supabase's built-in sender only mails members of your Supabase organisation, 2 per hour, so friends would never get their confirmation email. | |
| AI Coach | Off at first; then Groq free or Anthropic paid | See `AI-PROVIDERS.md`. The app works fully offline without it. | Groq: 100 requests a day for the whole account |

Rejected options:
- **GitHub Pages**: it would serve the app from `/aura-up/`, which breaks the service worker and media paths unless the app is changed.
- **Netlify or Vercel**: they would also work, but add nothing over Cloudflare for this app.
- **Self-hosting Supabase**: you would have to run a server.

### Email for sign-up confirmation: your decision

| Option | What you need | Cost | Note |
| --- | --- | --- | --- |
| A. **Brevo** SMTP (recommended to start) | Brevo account; verify one sender address with the 6-digit code Brevo emails to it | Free plan, no card needed (Brevo advertises 300 emails a day) | Easiest. A Gmail or other free-mail sender can't be domain-authenticated, so some mail may land in spam; tell friends to check. |
| B. **Resend** SMTP with your own domain | A domain you own + DNS records | Free (about 100 a day); a domain costs about $10 a year | Best deliverability. Buying a domain is a spending decision. |
| C. No SMTP; switch email confirmation off | Nothing | Free | Only allowlisted emails can sign up, but no one proves they own the address, and password-reset emails won't arrive. Supabase advises against this. Not done unless you ask. |

#### Brevo details (option A)

| Setting | Value | Where |
| --- | --- | --- |
| `SMTP_HOST` | `smtp-relay.brevo.com` | fixed |
| `SMTP_PORT` | `587` (465 and 2525 also work) | fixed |
| `SMTP_USER` | The login shown on Brevo's SMTP page (your account email or an `…@smtp-brevo.com` address) | Brevo → Settings → SMTP & API → SMTP |
| `SMTP_PASS` | An **SMTP key**, not an API key | Brevo → Settings → SMTP & API → SMTP keys → Generate |
| `SMTP_ADMIN_EMAIL` | The verified sender address | Brevo → Settings → Senders, Domains, IPs → Senders |

The key goes straight into the GitHub `hosted` environment; it never passes through chat or the repository.

## How the deploy workflow can run without touching `main`

GitHub only offers the **Run workflow** button (`workflow_dispatch`) for workflows that are on the default branch, and `main` is not to be changed without your approval. So the workflow has a second trigger:

| Trigger | What runs | Needs `main` changed? |
| --- | --- | --- |
| Push to the branch `deploy/hosted` | **Dry run**, always, unless the newest commit message contains `[deploy]`, `[deploy everything]`, `[deploy backend]` or `[deploy frontend]` | No |
| Run workflow button | Dry run unless you untick it | Yes: the file must be on `main` first (later, with your approval) |

No other branch, pull request or schedule starts it, so nothing deploys by accident. The `plan` job writes what it decided (target, dry run or real) to the run summary before anything else runs.

Two settings on the `hosted` environment keep the secrets and real runs under your control:
1. **Deployment branches and tags → Selected branches → `deploy/hosted`** (add `main` later if you want the button). A workflow on any other branch can't read the secrets. Strongly recommended.
2. **Required reviewers → you** (optional). GitHub then asks you to approve each job that uses the environment: three clicks for a dry run (check, Supabase, Cloudflare) and four for a real run (plus the smoke test). Without it, a push to `deploy/hosted` runs straight away, and only commits marked `[deploy]` change anything.

This session can't change GitHub settings: the environments, variables and secrets APIs are blocked by its network proxy (checked 2026-12-20). You make these settings in GitHub's own screens; the list is in "Your steps" below.

## What the deploy workflow does

The workflow is `.github/workflows/deploy-hosted.yml`: **dry run by default.**

| Job | Dry run (default) | Real run |
| --- | --- | --- |
| Preflight | Checks every setting by name. Refuses a secret key in `VITE_SUPABASE_ANON_KEY`, a non-https `APP_URL` or a malformed project ref. Runs all unit tests, builds the app with the hosted public settings, and fails if the build contains anything secret-looking. | same |
| Backend | Links the project. Shows the migrations it would apply and the Auth settings it would change. Counts allowlist addresses. Lists the names of the function settings it would set. | Applies migrations (`db push`, never a reset). Adds allowlisted emails (never removes). Sets only the function secrets you provided (never unsets). Deploys `coach` and `account`. Applies the Auth settings. |
| Frontend | Reports how many files it would upload. | Creates the Pages project if missing; uploads `dist/`. |
| Smoke test | n/a | Checks that the app page and a deep link answer, and that the Coach gateway answers 401 without a login. |

The Auth settings are changed by `scripts/hosted/auth-config.mjs`:
- `site_url` = `APP_URL`;
- `APP_URL` is added to the redirect allow list, and existing entries are kept;
- the friends-only hook is switched on;
- custom SMTP is set only if the project has none yet, and the email limit is raised to 30 an hour.

It never changes email confirmation, sign-up switches, JWT or provider settings, and never prints a secret.

The repository is public, so workflow logs are public. The log shows setting **names** and counts, never values or friends' addresses.

## Settings for the `hosted` GitHub environment

Variables are not secret and are visible in the repository settings. Secrets are encrypted.

| Name | Kind | Example / where to get it | Needed for |
| --- | --- | --- | --- |
| `SUPABASE_PROJECT_REF` | variable | 20 letters from the project URL | all |
| `VITE_SUPABASE_ANON_KEY` | variable | Project Settings → API keys → **publishable** key (public by design) | app |
| `CLOUDFLARE_PROJECT_NAME` | variable (optional) | Default `aura-up`; decides the `*.pages.dev` name | app |
| `APP_URL` | variable (optional) | Default `https://<CLOUDFLARE_PROJECT_NAME>.pages.dev`. Set it if Cloudflare gives the project a different address (it adds a suffix when the name is taken). | all |
| `VITE_SUPABASE_URL` | variable (optional) | Default `https://<ref>.supabase.co` | app |
| `SUPABASE_ACCESS_TOKEN` | secret | supabase.com → Account → Access Tokens | backend |
| `SUPABASE_DB_PASSWORD` | secret (optional) | Database password; without it the CLI uses a temporary login role | backend |
| `CLOUDFLARE_API_TOKEN` | secret | dash.cloudflare.com → API Tokens → Custom: Account · Cloudflare Pages · Edit | app |
| `CLOUDFLARE_ACCOUNT_ID` | secret | Cloudflare dashboard → Account ID | app |
| `FRIEND_EMAILS` | secret | Friends' emails, separated by commas or new lines | allowlist |
| `SMTP_USER`, `SMTP_PASS`, `SMTP_ADMIN_EMAIL` | secrets | From Brevo (table above) | email |
| `SMTP_HOST`, `SMTP_PORT` | secrets (optional) | Default `smtp-relay.brevo.com` and `587`; set them only for another provider | email |
| `SMTP_SENDER_NAME`, `FRIENDS_ONLY` | variables (optional) | `Aura-Up`; `false` turns the allowlist hook off (not recommended). While it is on, the sign-up screen also says the app is invite-only. | |
| `AI_ENABLED`, `AI_PROVIDER`, `AI_MODEL`, `AI_PER_DAY`, … | variables (optional) | See `AI-PROVIDERS.md`. Leave `AI_ENABLED` unset to keep the Coach offline. | AI |
| `AI_API_KEY` | secret (optional) | Provider key | AI |

Recommended protection: see "How the deploy workflow can run without touching `main`" above.

## Your steps (logins and credentials only)

Each step is a sign-in or a paste into the provider's own screen. Nothing goes through this chat, and you run no commands.

| # | Where | What you do | What you get |
| --- | --- | --- | --- |
| 1 | supabase.com | Sign in (GitHub sign-in works). New project, Free plan, region near your friends. Save the database password in your password manager. | Project ref (in the URL) and the **publishable** key (Project Settings → API keys) |
| 2 | supabase.com → Account → Access Tokens | Generate a token named `aura-up-deploy` | `SUPABASE_ACCESS_TOKEN` |
| 3 | dash.cloudflare.com | Sign up (free). Copy the **Account ID** from the account home. My Profile → API Tokens → Create Custom Token: **Account · Cloudflare Pages · Edit**, your account only. | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` |
| 4 | brevo.com (free plan) | Sign up. Settings → Senders: add your sender address and enter the 6-digit code. Settings → SMTP & API → SMTP keys → Generate. | `SMTP_USER`, `SMTP_PASS`, `SMTP_ADMIN_EMAIL` |
| 5 | github.com/hirenmp10/aura-up → Settings → Environments | New environment `hosted`. Deployment branches: Selected → `deploy/hosted`. Optional: Required reviewers → you. | |
| 6 | Same screen → Environment secrets / variables | Paste the secrets from steps 2–4, plus `FRIEND_EMAILS`. Add the variables `SUPABASE_PROJECT_REF` and `VITE_SUPABASE_ANON_KEY`. | |
| 7 | This chat | Say "create deploy branch". I push `deploy/hosted`, which starts a **dry run**; I read the log and report. | Dry-run report |
| 8 | This chat | Say "deploy" when you're happy. I push a `[deploy]` commit to `deploy/hosted`. | The app at `APP_URL` |

Later: to add a friend, edit `FRIEND_EMAILS` and ask for a `[deploy backend]` run. AI Coach stays off until you choose a provider (`AI-PROVIDERS.md`); that adds one secret and three variables.

## Operating notes

- **Pausing**: Supabase pauses a free project after a week without activity. If friends stop using the app, restore it under Dashboard → Project → Restore; data is kept.
- **Backups**: the Free plan has none. Each user can download their own data with the app’s “Export my data” button (photos are not included). Weekly `supabase db dump` backups to a private place are a possible next step; they would need your storage choice.
- **Removing a friend**: Dashboard → Table Editor → `signup_allowlist` → delete the row. That stops new sign-ups. To remove their existing account, use Authentication → Users → delete; the app's `account` function also lets users delete their own account.
- **Guests**: "Continue as guest" keeps data only on that phone and never reaches the server or the AI.
- **Updating the app**: a `[deploy frontend]` (or `[deploy]`) commit on `deploy/hosted`, approved by you. Since Sprint 07 a frontend-only run first checks that every migration is already applied (`db push --dry-run` must say "up to date") and stops otherwise, so a new screen never reaches friends before the tables it needs.
- **Kill switch for AI, instant** (Sprint 07, migration 16): Dashboard → Table Editor → `ai_settings` → set `enabled` to `false`. Within seconds the Coach reports "paused" and nothing more reaches the provider; set it back to `true` to resume. No deploy needed. Details in `docs/sprint-07/ROLLBACK.md`.
- **Kill switch for AI, permanent**: set `AI_ENABLED` to `false` and approve a `[deploy backend]` run.
- **Live AI smoke test** (Sprint 07): `[live-smoke]` in the deploy commit message, or the `live_smoke` box on the Run workflow button, adds one job after the normal smoke test. It creates a throwaway `@example.test` user, sends exactly one Coach question, checks the answer, accepting the workout, persistence on a second device and consent withdrawal, then deletes the user. It runs at most once a day and refuses providers that bill per request unless a separate setting allows it. The summary gives a verdict, from OFFLINE or SIMULATED up to LIVE_VERIFIED, based on server-side evidence rather than the model name. See `docs/sprint-07/LIVE-AI-READINESS.md`.
- **When something fails**: provider and server failures appear under Dashboard → Edge Functions → `coach` → Logs as one line each (error code, HTTP status, provider status code; no user id, question or answer). A screen that crashes in a friend's browser shows a Reload screen and keeps a short scrubbed note on that device only; they can copy it to you.

## Tested here (local stack, synthetic data)

| Check | Result |
| --- | --- |
| Migration 14 on real Supabase Postgres: auth service can run the hook; browser roles cannot read the list or call the function | `t f f`, 1 policy |
| Real Supabase Auth with the hook on: unlisted → 403; listed with different letter case → 200; stranger → 403 with the invite-only message | Passed; existing users kept |
| App shows the message on refused sign-up | `walkthrough-output/18-friends-only-signup-blocked.png` |
| Hook off (local default): sign-up open as before | 200 |
| Unit tests: hook, allowlist parser (no echo of bad entries), add-only SQL, Auth-settings plan (no secret in output, SMTP never replaced, confirmation untouched) | `tests/signup-allowlist.test.ts`, `tests/hosted-auth-config.test.ts` |
| Workflow syntax | actionlint 1.7.7: no findings |
| Push-trigger decision (`plan` job) with 8 sample commit messages: plain, `[deploy]`, `[deploy backend]`, `[deploy frontend]`, `[deploy everything]`, unknown marker, marker in body, empty | All matched the table above |
| Preflight guard with synthetic values: publishable key ok; `sb_secret_` and service_role JWT refused; http `APP_URL` refused; missing Cloudflare secrets refused | Passed |
| Function-secrets step: empty values skipped, names only in output, file mode 600 | Passed |
| Real Supabase Management API, Cloudflare upload, real SMTP | **Not run**: needs your accounts and approval |
