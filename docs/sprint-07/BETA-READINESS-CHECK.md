# Beta readiness check (Sprint 07)

Each item of the beta review, the evidence for it, and what is still unverified. "Real stack" means the local
integration run: real Postgres, Auth, email (Mailpit) and Edge Functions in Docker, with a provider stub and no outbound
AI calls (`npm run integration`, 11 stages). Everything below ran on 2026-12-21 on the final Sprint 07 code.

| Item | Evidence | Result |
| --- | --- | --- |
| All 16 migrations | Real stack stage 4 applies 1–16 to a clean database in order. Migrations 15 and 16 are also tested on a database that already holds records (`preference-sync`, `beta-protection` tests). | PASS |
| Cross-device sync | Real stack stage 7 uses a second browser on the same account. `preference-sync.test.ts` covers preferences, cleared values, deleted-workout notes and conflict choice across two devices. | PASS |
| AI emergency shutdown | Real stack stage 9: the owner's switch pauses the AI at once, and the browser can neither read nor flip it. Unit tests: a switch that can't be read counts as paused. | PASS |
| Per-user limits | `ai-gateway.test.ts`: minute, day and token limits; users can't reset their usage or call the limit functions. | PASS |
| Global limits | `ai-gateway.test.ts` (shared budget), `beta-protection.test.ts`: the shared budget running out is logged for the owner. | PASS |
| Duplicate handling | Real stack stage 9: a request id reaches the provider at most once (409 on repeat). `ai-verification.test.ts`: the same wording with a new id is a new question and is answered; the browser gives every question a fresh id. | PASS |
| Cancellation | Real stack stage 10: Stop in the UI, the owner RPC cancels the held provider call before its deadline, no late reply, the next question gets a normal answer, and a second account can't cancel with the same id. | PASS |
| Consent withdrawal | Real stack stage 9 (refused before any provider call, refused again after withdrawal, another account's consent doesn't count) and stage 11 (after withdrawal the browser sends nothing and a direct request gets 403). | PASS |
| Account deletion | Real stack stage 9: needs a token, typed DELETE and the password; can't be pointed at another account; deletes everything of A and keeps B's. Stage 11 deletes its smoke account at the end. | PASS |
| Error recovery | `error-report.test.ts`; crash screen checked in a real browser (blocked lazy chunk shows "Aura-Up was updated"); provider errors fall back to the offline answer (`scripts/check-sprint.mjs`, gateway unit tests). | PASS |
| Deployment rollback | `docs/sprint-07/ROLLBACK.md`. Tested here: the AI pause, the frontend-only deploy refusing while a migration is pending, and every deploy write being guarded (`deploy-workflow.test.ts`). | PARTLY: Cloudflare's one-click rollback and a function redeploy need the hosted accounts |
| Friends-only authentication | `signup-allowlist.test.ts` (hook logic). **New this sprint: real Auth with the hook switched on**, using a scratch copy of the local config: empty list refuses everyone (403 with the invite-only message); a listed friend is accepted even with different letter case; a stranger and a plus-address of the friend are refused; only the friend's account exists afterwards. | PASS |
| Mobile browsers | Responsive e2e: 13 screens × 8 widths (104/104). **New `scripts/e2e/mobile.mjs`**: iPhone SE, iPhone 13, Pixel 7 and Galaxy S9+ in portrait and landscape, with touch input, mobile user agent and pixel ratio: onboarding by tapping, bottom navigation, the Coach box, 8 screens, zoom allowed, no page errors (112/112). | PASS on Chromium; Safari unverified (below) |

## Found and fixed

- **iOS Safari would zoom the page** when a person tapped the workout filter, the calendar date field or the quiet-hours
  times: those fields were 14 px, and Safari zooms on focus below 16 px. Touch screens now get 16 px fields; mouse
  screens are unchanged (`src/index.css`). The phone check failed on these three screens before the fix and passes after.
- **The hosted deploy never confirmed the friends-only hook.** Its smoke step was named "…and friends-only sign-up"
  but did not check sign-up, and the Auth step trusted the API's 200. The Auth step now reads the setting back and stops
  the deploy if the hook is off or points elsewhere (tested); the smoke step's name now says what it checks.
- The Coach Stop test expected the old "AI answer" label for the stub. The stub is now declared as a simulation, so the
  app correctly says "Simulated AI answer (test stand-in)" and the test checks that.

## Not verified here

- **Safari / WebKit.** Only Chromium is installed in this environment. The phone check emulates touch, size and pixel
  ratio, not Safari's engine. The first friend on an iPhone is the first real Safari test; the 16 px fix above removes
  the most common Safari-only problem.
- **Cloudflare rollback and function redeploy** need the hosted accounts; the steps are in `ROLLBACK.md`.
- **The hook on hosted Supabase** is switched on by `scripts/hosted/auth-config.mjs` through the Management API, which
  now reads the setting back and fails the deploy if it is not on. That path runs only once the accounts exist.

## Other checks on the final code

| Check | Result |
| --- | --- |
| TypeScript | clean |
| Unit tests (Vitest) | 52 files, 704/704 |
| Coach rule evaluation | 528 run, 0 failed |
| Training simulation, 24 users × 10 weeks | 0 invalid, 0 failures |
| Held-out / Sprint 05 / review sets | 40/40 · 30/30 · 117/117 (deterministic and simulated) |
| Guest production build | OK |
| Browser e2e: coach card · player · ranges · responsive · phones | 7/7 · 11/11 · 17/17 · 104/104 · 112/112 |
| Full local integration on real Supabase | 11/11 stages; stage 11 verdict SIMULATED with the stub's request id as evidence |
