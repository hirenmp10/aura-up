# Sprint 04 report: Windows verification, setup hardening, AI adapter, hosting prep, training and Coach improvements

Branch `claude/sprint-04-setup`, on top of `aa4dd3e`. The first part was pushed with your approval. The training, Coach and hosting work in §6 is six local commits, not yet pushed. Nothing is merged.

No deploys, no merges, no paid requests and no changes to hosted services. Only synthetic data was used.

## Results at a glance

| Task | State | Evidence |
| --- | --- | --- |
| 1. Windows verification | **Passed on GitHub's Windows and Linux runners** | [Run 50655681641](https://github.com/hirenmp10/aura-up/actions/runs/50655681641): both jobs green |
| 2. Setup hardening | **Done, verified on Linux with the real Docker stack** | Harness: 30/30 checks pass (PowerShell 7, path with spaces); real stack: 14/14 migrations, data kept across restarts |
| 3. Hosting (free tier, friends only) | **Prepared, not deployed** | `HOSTING.md`, `deploy-hosted.yml` (dry run by default; runs from a `deploy/hosted` branch without touching `main`), migration 14 tested against the real Supabase Auth locally |
| 4. Real AI | **Adapter done; no live provider called** | `AI-PROVIDERS.md`; 7 unit tests; end to end through the real gateway to a labelled synthetic stub |
| 5. Browser testing | **17/17 scripted steps passed, + 1 friends-only check** | `WALKTHROUGH-RESULTS.md`; screenshots 01–18 |
| 6. Training, Coach, rebrand, layout | **Done locally** | §6 below |
| Tests | **522/522 pass** in 36 files (484 at the first push), `tsc` clean, build passes | `npx vitest run`, `npx tsc --noEmit`, `npm run build` |
| Coach evaluations | 528/528 scenarios; held-out 40/40; Sprint 03 review set **113/117** (was 95) | `npm run coach:eval`, `coach:heldout` |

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

## 6. Second round: training, Coach, rebrand, layout

**Name.** Every user-visible "FitnessApp" is now "Aura-Up": page title, install name, logo, notifications, export file name. Storage keys and database names are unchanged, so existing data on phones and in Supabase still loads.

**Calisthenics progression.** 15 new written exercises (dead hang, scapular pull, negative pull-up, inverted row, archer push-up, ring support, tuck L-sit and more) form seven ladders: pull-up, push-up, dip, squat, core, hanging and overhead.
- Each exercise page shows its ladder: step x of n, the easier and harder step, and whether your kit and limits allow it.
- Ladder steps appear in plans only in calisthenics mode or with a bodyweight goal, so gym plans are unchanged.
- The Coach's pull-up answer names your furthest logged step and the next allowed one.

**Resistance tubes.** 5 new movements (overhead press, split squat, pull-apart, face pull, woodchop), so 16 movements × 5 ratings. Anchored moves say where to anchor.

**Beast Mode.** With calisthenics and tubes together, the generator pairs a tube move with a bodyweight move as a superset. The session preview labels Superset A, B…; the live session goes straight into the partner without rest. Time estimates count that. Swaps and removals keep pairs intact.

**Coach.**
- 18 of the 22 phrasings the Sprint 03 review set missed now work. Examples: a hotel or a friend's house, "2 hours", the weekend and next week (today's plan is left alone), "sore … something light", "calisthenics only from now on", "sub out the final two moves", "I don't like running", "did my squat go up?". The four left are the cases documented as disputed by design. Tests: `tests/coach-phrasing.test.ts`.
- First-second questions now wait for the gateway status (up to 8 s) instead of being answered offline.
- AI consent is restored from the server after signing in, so it no longer shows "off" when you had agreed.

**Onboarding and Home.** Sample history is off unless you turn it on, is never synced, and can be added later in Profile. Rest days on Home say what's next and how long it takes. With `FRIENDS_ONLY` on (the hosted default), the sign-up screen says the app is invite-only.

**Exercise demonstrations.** The new exercises are in the media pipeline (`EXERCISE_MEDIA_MANIFEST.json`: 74 exercises, written cues and pose plans; 0 videos, unchanged).

**Layout.** `scripts/e2e/responsive.mjs` opens 12 screens at 6 widths (320 to 1366 px). It fails on sideways scrolling, a missing heading or a navigation target under 40 px. The one failure (Progress tabs at 320 px) was fixed: 72/72 pass.

**Account isolation and privacy.**
- `tests/isolation.test.ts` (RLS on the real migrations), `tests/consent-restore.test.ts` and the friends-only tests pass.
- The full-stack check (integration stage 9: consent, isolation, account deletion) runs in GitHub Actions. In this sandbox stages 1–5 pass; stage 6 stops because the Edge Runtime container rejects this sandbox's inspecting proxy certificate (`UnknownIssuer`). Certificate checks were not disabled.

**Hosting.**
- Brevo SMTP is checked against Brevo's own docs and is the recommended email option.
- The deploy workflow now runs from a push to `deploy/hosted`: always a dry run unless the commit says `[deploy]`, so `main` stays untouched.
- The workflow now works out the Pages name, app address, Supabase URL and Brevo host and port itself, so you enter two variables and seven secrets (plus the optional database password).
- Bug fixed before it could bite: the workflow's "no secrets in the build" check matched the text `sb_secret_` inside supabase-js, so every hosted build would have failed. It now looks for full-length keys and service-role tokens (`scripts/hosted/scan-bundle.mjs`, 4 tests).
- This session cannot change GitHub settings: the environments, variables and secrets APIs are blocked by its proxy. You make those settings in GitHub's screens (`HOSTING.md`, "Your steps").

## Blockers: what needs you

| Needed | Why |
| --- | --- |
| Approval to push the six local commits to `claude/sprint-04-setup` | Nothing from §6 is on GitHub yet |
| Approval to run the integration workflow on that branch | Full-stack isolation and privacy evidence (stage 9); it can't complete in this sandbox |
| Approval to open the pull request into `development/ai-coach-latest` | You asked to approve before it is published |
| Supabase project + access token; Cloudflare account, Account ID + Pages token; Brevo sender + SMTP key | Hosting; only you can sign in and create credentials (`HOSTING.md`, steps 1–4) |
| The `hosted` GitHub environment, its branch rule and secrets | This session can't reach those settings (steps 5–6) |
| Approval to create `deploy/hosted` (dry run), then to deploy | The workflow runs only from that branch |
| Later: your AI provider choice and key | The Coach works offline until then; Groq is free, Anthropic is paid |
