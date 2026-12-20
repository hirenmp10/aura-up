# Sprint 04 report: Windows verification, setup hardening, AI adapter, hosting prep, app walkthrough

Branch `claude/sprint-04-setup`, on top of `aa4dd3e`. These changes are committed locally but not pushed.

No deploys, no merges, no paid requests and no changes to hosted services. Only synthetic data was used.

## Results at a glance

| Task | State | Evidence |
| --- | --- | --- |
| 1. Windows verification | **Workflow ready, not run** (needs a push and your go-ahead) | `.github/workflows/setup-verification.yml`; actionlint clean; every step replayed in this Linux container |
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

**Not yet proven:** a real Windows run, Docker Desktop, and Windows PowerShell 5.1. These need the workflow run.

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
| Approval to **push** `claude/sprint-04-setup` | So the workflows exist on GitHub |
| Approval to **run** "Setup verification (Windows + Linux)" | The only way to prove Windows without your PC (free: the repository is public) |
| Supabase project + access token; Cloudflare account + Pages token; an email sender (Brevo, Resend or none: your choice) | Hosting; only you can log in and create credentials |
| Your choice of AI provider, and its key (pasted by you into GitHub or Supabase secrets, never chat) | Live AI; Groq is free, Anthropic is paid |
