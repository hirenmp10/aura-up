# Sprint 04: hosting Aura-Up for friends (free tier)

**Status: prepared, not deployed.** No hosted resource has been created or changed. The deploy workflow exists but has not run.

Sources were read on 2026-12-20:
- Supabase pricing, custom SMTP and Auth Hooks docs;
- Cloudflare Pages limits, "Serving Pages" and Direct Upload docs.

Email-provider free tiers come from third-party pricing summaries; check them on the provider's own site.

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
| A. **Brevo** SMTP, sender = an address you own | Brevo account; verify the sender address | Free (about 300 emails a day) | Easiest. Mail from a Gmail address sent through Brevo may land in spam; tell friends to check. |
| B. **Resend** SMTP with your own domain | A domain you own + DNS records | Free (about 100 a day); a domain costs about $10 a year | Best deliverability. Buying a domain is a spending decision. |
| C. No SMTP; switch email confirmation off | Nothing | Free | Only allowlisted emails can sign up, but no one proves they own the address, and password-reset emails won't arrive. Supabase advises against this. Not done unless you ask. |

## What the deploy workflow does

The workflow is `.github/workflows/deploy-hosted.yml`: **manual only, dry run by default.**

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
| `APP_URL` | variable | `https://aura-up.pages.dev` | all |
| `VITE_SUPABASE_URL` | variable | `https://<ref>.supabase.co` | app |
| `VITE_SUPABASE_ANON_KEY` | variable | Project Settings → API keys → **publishable** key (public by design) | app |
| `CLOUDFLARE_PROJECT_NAME` | variable | `aura-up` (decides the `*.pages.dev` name) | app |
| `SUPABASE_ACCESS_TOKEN` | secret | supabase.com → Account → Access Tokens | backend |
| `SUPABASE_DB_PASSWORD` | secret (optional) | Database password; without it the CLI uses a temporary login role | backend |
| `CLOUDFLARE_API_TOKEN` | secret | dash.cloudflare.com → API Tokens → Custom: Account · Cloudflare Pages · Edit | app |
| `CLOUDFLARE_ACCOUNT_ID` | secret | Cloudflare dashboard → Account ID | app |
| `FRIEND_EMAILS` | secret | Friends' emails, separated by commas or new lines | allowlist |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_ADMIN_EMAIL` | secrets | From Brevo or Resend | email |
| `SMTP_SENDER_NAME`, `FRIENDS_ONLY` | variables (optional) | `Aura-Up`; `false` turns the allowlist hook off (not recommended) | |
| `AI_ENABLED`, `AI_PROVIDER`, `AI_MODEL`, `AI_PER_DAY`, … | variables (optional) | See `AI-PROVIDERS.md`. Leave `AI_ENABLED` unset to keep the Coach offline. | AI |
| `AI_API_KEY` | secret (optional) | Provider key | AI |

Recommended protection: under **Settings → Environments → hosted**, add yourself as a required reviewer. Every run then waits for your click.

## Your steps (logins and credentials only)

1. **Supabase**: sign in, create a Free project (any region near your friends), and create an access token.
2. **Cloudflare**: sign up (free) and create the Pages API token.
3. **Email**: choose A, B or C above and create the account.
4. **GitHub**: in the `hosted` environment, paste the secrets above. You paste them; they never go through this chat. I can create the environment and set the non-secret **variables** through the GitHub API once you approve that.
5. Tell me to run the workflow as a **dry run**. I'll read the log and report.
6. After you approve, run it for real. The app is then at `APP_URL`. Add friends to `FRIEND_EMAILS` and rerun with target `backend`.

## Operating notes

- **Pausing**: Supabase pauses a free project after a week without activity. If friends stop using the app, restore it under Dashboard → Project → Restore; data is kept.
- **Backups**: the Free plan has none. Each user can download their own data with the app’s “Export my data” button (photos are not included). Weekly `supabase db dump` backups to a private place are a possible next step; they would need your storage choice.
- **Removing a friend**: Dashboard → Table Editor → `signup_allowlist` → delete the row. That stops new sign-ups. To remove their existing account, use Authentication → Users → delete; the app's `account` function also lets users delete their own account.
- **Guests**: "Continue as guest" keeps data only on that phone and never reaches the server or the AI.
- **Updating the app**: rerun the workflow with target `frontend` (or `everything`).
- **Kill switch for AI**: set `AI_ENABLED` to `false` and rerun with target `backend`.

## Tested here (local stack, synthetic data)

| Check | Result |
| --- | --- |
| Migration 14 on real Supabase Postgres: auth service can run the hook; browser roles cannot read the list or call the function | `t f f`, 1 policy |
| Real Supabase Auth with the hook on: unlisted → 403; listed with different letter case → 200; stranger → 403 with the invite-only message | Passed; existing users kept |
| App shows the message on refused sign-up | `walkthrough-output/18-friends-only-signup-blocked.png` |
| Hook off (local default): sign-up open as before | 200 |
| Unit tests: hook, allowlist parser (no echo of bad entries), add-only SQL, Auth-settings plan (no secret in output, SMTP never replaced, confirmation untouched) | `tests/signup-allowlist.test.ts`, `tests/hosted-auth-config.test.ts` |
| Workflow syntax | actionlint 1.7.7: no findings |
| Preflight guard with synthetic values: publishable key ok; `sb_secret_` and service_role JWT refused; http `APP_URL` refused; missing Cloudflare secrets refused | Passed |
| Function-secrets step: empty values skipped, names only in output, file mode 600 | Passed |
| Real Supabase Management API, Cloudflare upload, real SMTP | **Not run**: needs your accounts and approval |
