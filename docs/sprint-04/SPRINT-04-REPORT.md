# Sprint 04 report: Windows verification, setup hardening, AI adapter, hosting prep, app walkthrough

Branch `claude/sprint-04-setup`, on top of `aa4dd3e`. Pushed with your approval; the branch is not merged.

No deploys, no merges, no paid requests and no changes to hosted services. Only synthetic data was used.

## Results at a glance

| Task | State | Evidence |
| --- | --- | --- |
| 1. Windows verification | **Passed on GitHub's Windows and Linux runners** | [Run 50655681641](https://github.com/hirenmp10/aura-up/actions/runs/50655681641): both jobs green |
| 2. Setup hardening | **Done, verified on Linux with the real Docker stack** | Harness: 30/30 checks pass (PowerShell 7, path with spaces); real stack: 14/14 migrations, data kept across restarts |
| 3. Hosting (free tier, friends only) | **Prepared, not deployed** | `HOSTING.md`, `deploy-hosted.yml` (manual, dry run by default), migration 14 tested against the real Supabase Auth locally |
| 4. Real AI | **Adapter done; no live provider called** | `AI-PROVIDERS.md`; 7 unit tests; end to end through the real gateway to a labelled synthetic stub |
| 5. Browser testing | **17/17 scripted steps passed, + 1 friends-only check** | `WALKTHROUGH-RESULTS.md`; screenshots 01–18 |
| Tests | **484/484 pass** (was 462), `tsc` clean, build passes | `npx vitest run`, `npx tsc --noEmit`, `npm run build` |

## 1. Automated Windows verification

The workflow is `setup-verification.yml`. It starts manually only and has read-only permissions.

**Windows job** (windows-2025): the checkout path contains spaces, and Git's CRLF conversion is on, as on a typical Windows PC. It runs:
- `npm ci`;
- `tsc`;
- all unit tests (fails below 462);
- a dedicated check of the earlier Windows fixes (media replacement, integration lib, secrets);
- the junction link type;
- the build;
- the setup scenario harness under **both** Windows PowerShell 5.1 and PowerShell 7;
- `-CheckOnly` and `-NoStart`;
- the double-click `Setup Aura-Up.cmd`.

The harness, `scripts/windows/test-setup.ps1`, covers:
- CheckOnly writes nothing;
- an interrupted install is detected;
- a wrong project folder is refused;
- a first run without Docker;
- existing settings stay byte-identical;
- a secret in `.env.local` is refused;
- port 5173 held by another program is named;
- app start, reuse and stop.

**Linux job** (ubuntu-24.04, real Docker; GitHub's Windows runners cannot run Linux containers):
- first run on a clean stack;
- a synthetic sign-up;
- a repeat run, which must reuse the app and leave the settings unchanged;
- a settings change, which must restart the stack and keep the user.

**Results on Windows** ([run 50655681641](https://github.com/hirenmp10/aura-up/actions/runs/50655681641), windows-2025):
- 484/484 tests pass;
- the type check and the build pass;
- the checkout path contains spaces, and files have Windows (CRLF) line endings;
- `node_modules` links are junctions, so no symlink permission is needed;
- the setup harness passes 31/31 under Windows PowerShell 5.1.26100 and 31/31 under PowerShell 7.6;
- `npm.cmd run setup -- -CheckOnly` and `-NoStart` behave as expected;
- `Setup Aura-Up.cmd` works.

**Results on Linux**, with the real Docker stack:
- all 14 migrations applied;
- the backend was ready before the app started;
- a repeat run reused the app and left the settings files unchanged;
- changing the settings restarted the stack and kept the test user.

The first three runs found three Windows-only bugs. All are fixed on this branch:
1. **Windows PowerShell 5.1 stopped the setup script whenever `git` printed a warning.** Here the warning was a missing commit in a shallow clone, and the script ended before its summary. This affects users, not just CI. Commands such as `git`, `npm` and the Supabase CLI now run in a mode where warnings don't stop the script; their exit codes decide success.
2. **On Windows, the test build kept the squat video it should remove.** GitHub's temp folder has a short 8.3 name, so two paths to the same file didn't match. Fixed by resolving both paths in full before comparing.
3. **The workflow called `npm` instead of `npm.cmd`.** Inside PowerShell, plain `npm` drops the `--`, so the script never received `-CheckOnly`. The docs already used `npm.cmd`.

**Still not covered:** Docker Desktop on a real PC. GitHub's Windows runners cannot run Linux containers, so the Windows job only checks that setup reports this clearly.

## 2. Setup script

Everything is in `scripts/windows/setup-aura-up.ps1`; the full list is in `LOCAL-SETUP.md` §1. It handles:
- missing Git, Node or Docker;
- Docker stopped or in Windows-containers mode;
- interrupted or stale installs;
- the wrong folder or OneDrive;
- busy ports (it names the program and never kills it);
- an app that is already running (reused);
- changed function settings (restart, data kept);
- missing migrations (it gives the command that applies them without a reset);
- waiting for the backend before the app starts.

It never overwrites `.env.local` or `supabase\functions\.env`, and never resets data.

## 3. Hosting

The recommendation costs $0 a month: **Cloudflare Pages + Supabase Free**, with the Coach offline until you pick a provider. The details, limits and reasoning are in `HOSTING.md`.

- **Friends only:** migration 14 adds an allowlist and a Before User Created hook. It was tested against real Supabase Auth with synthetic users:
  - an unlisted email gets 403 and the app shows "Aura-Up is invite-only…";
  - a listed email gets 200, whatever its letter case;
  - the hook is off locally, and local sign-up is unchanged.
- **Deploy workflow** (`deploy-hosted.yml`):
  - **Writes:** adds migrations, function secrets and allowlist entries; never deletes, resets or unsets anything. It sets only the Auth settings Aura-Up needs.
  - **Leaves alone:** an SMTP server set in the dashboard, and email confirmation.
  - **Logs:** names and counts only; never secrets or friends' addresses. The repository is public, so this matters.
  - **Checks:** preflight blocks secret keys in browser variables; a smoke test checks the app, deep links and the gateway.

## 4. AI providers

Anthropic is unchanged and stays the default. An optional OpenAI-compatible adapter adds Groq, Gemini, OpenRouter, Ollama and any compatible URL. It sends the same strict JSON schema and system prompt, and its replies pass through the same consent, quota, safety and validation steps.

The schema meets strict-mode rules (22 closed objects, every field required).

**Recommendation:** Groq `openai/gpt-oss-120b` on the free tier for friends. It enforces strict schemas, does not retain data by default, and allows 100 requests a day for the whole account. Use Anthropic Sonnet 5.5 if you want the evaluated quality and approve spending. Use Gemini's free tier only with synthetic data, because Google may use free-tier content. Not one real provider reply has been tested.

## 5. Browser walkthrough

The walkthrough ran against the local stack in a 390×844 phone viewport. All steps passed:
- sign-up and email confirmation;
- onboarding;
- home;
- Coach offline answer → "Use this workout" → shown on Home after reload;
- calisthenics, resistance tube and Beast Mode sessions;
- a 15-set session logged and finished;
- progress;
- memory ("dislike burpees") listed under Privacy;
- AI consent;
- an AI answer through the real gateway and adapter, from the labelled stub;
- offline fallback with the network cut;
- the safety reply (provider not called);
- sync after signing in again;
- a second account isolated;
- the friends-only refusal.

## Findings (not fixed: small product decisions)

1. **A question asked in the first second after opening the Coach is answered offline**, because the gateway status check hasn't finished yet. Possible fix: hold the first open question until the check finishes (≤ 1 s).
2. **After signing out and in again, the AI consent switch shows "off"** although the server still has the consent record. The app asks again rather than syncing the existing consent. This is safe but may confuse users.

## Blockers: what needs you

| Needed | Why |
| --- | --- |
| Supabase project + access token; Cloudflare account + Pages token; an email sender (Brevo, Resend or none: your choice) | Hosting; only you can log in and create credentials |
| Your choice of AI provider, and its key (pasted by you into GitHub or Supabase secrets, never chat) | Live AI; Groq is free, Anthropic is paid |
