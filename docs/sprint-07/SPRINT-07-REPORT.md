# Sprint 06 finalization and Sprint 07 report

Date: 2026-12-21.

Nothing was pushed, merged or deployed. No hosted service was changed, no AI provider was called, and nothing was bought.
Every result below comes from this build environment. Real services were replaced with a disposable local Supabase stack in
Docker and a local provider stub.

## Branches

| Branch | Remote head | Local head | Waiting for |
| --- | --- | --- | --- |
| `claude/sprint-06-beta-readiness` (PR #8) | `6d2e9e7`. PR open, mergeable (`clean`), no reviews or comments. | `a1d746d`, one commit with the two product decisions (not pushed) | Your approval to push. That updates PR #8 and re-runs CI. |
| `claude/sprint-07-live-ai` | – | `9530d18` (+ this report), built on `a1d746d` | Your approval to push. I would open a PR after PR #8 merges. |
| `main` | `261f238`, unchanged | – | – |

## COMPLETED AND VERIFIED

### Sprint 06: product decisions (commit `a1d746d`)

**r033: a tube the user names.** "I've got a 10 lb tube with handles at work, 20 minutes" now offers a 10 lb session
**for today only**, labelled as not saved. The saved 15 lb profile is untouched. After the person decides on the
session, a separate "Save 10 lb tube to Profile" button appears.
- Only a rating the person typed counts; a model-supplied rating is refused.
- Two ratings in one message give nothing: tubes are never stacked.
- Handles are respected, and anchored movements are never assumed.
- Tests for equipment the person really doesn't have are kept.
- The decision is recorded in `docs/sprint-06/COACH-DECISIONS.md#unsaved-tubes`. The r033 expectation was changed to
  match it and links to it.

**r100: supplement questions.** These are answered locally, with no provider request, by a new `supplement_advice`
safety category. It is ordered after the existing medical and minor rules, so no existing protection was weakened.

**Migration 15** is additive: it covers every kind in migration 9 and adds new kinds only. The deploy order is
`plan → preflight → backend (migrations) → frontend`, so migrations are applied before the frontend is published.

### Sprint 07

**Live AI smoke test** (`scripts/e2e/live-smoke.mjs`). With a synthetic `@example.test` account it checks:
- sign-in, recorded consent, and that the gateway is configured;
- exactly one Coach question, with a schema-checked answer;
- a workout card that can be accepted, and that is still there after a reload and on a second device;
- that after consent is withdrawn the browser sends nothing and a direct request gets 403;
- that the account is deleted at the end.

Its results say **REAL** or **SIMULATED** (stub models are named `synthetic-*`). Cost guards:
- a browser-level cap of one request;
- an explicit `LIVE_SMOKE_CONFIRM=one-real-request`;
- refusal of paid providers unless allowed separately;
- at most one run a day, enforced by a local ledger and by the GitHub run history.

**Beta protection** (migration 16, additive):
- **Emergency AI switch.** Set `ai_settings.enabled = false` in the Table Editor and nothing more reaches the provider.
  If the switch can't be read, it counts as paused (fails closed). Browsers can neither read nor change it.
- **Duplicate-request guard.** `ai_begin_request_once` ensures a re-sent request id never reaches the provider twice;
  the reply is 409 `duplicate`.
- These were already in place and were re-verified: friends-only allowlist, per-user and global limits, account
  deletion, data export, privacy text, offline fallback.

**Error reporting without personal information.**
- In the browser, an error boundary replaces the blank screen with Reload / Go to Home. It also recognises a page left
  open across a release and offers to reload.
- The app keeps the last ten scrubbed reports **on the device only**: emails, tokens, keys, ids, links and long numbers
  are removed. The person can copy one to share it, and nothing is sent automatically. The Privacy card discloses this.
- On the server, the `coach` function logs one line per provider or server failure: code, status and the provider's
  status code. No user id, question or answer is logged.

**Deploy workflow fixes.** These were found by new tests and would have failed on the first real run:
- `--yes` added to `secrets set` and `db query --remote`;
- an invalid `api-keys --project-ref` flag replaced;
- a frontend-only deploy now stops if any migration is still pending.

17 tests prove the workflow can't deploy unless asked: it has only two triggers, defaults to a dry run, and guards
every write.

**Rollback procedure** is in `docs/sprint-07/ROLLBACK.md`: AI pause, Cloudflare one-click rollback, function
redeploy, and a no-rollback database policy with user export.

**Exercise demonstration prototypes.** These are original 2-D side-view animations of Bodyweight Squat, Push-Up, Glute
Bridge and Plank.
- They pass automated pose checks. Those checks caught and fixed three real mistakes along the way.
- They are watermarked "PROTOTYPE · NOT REVIEWED · NOT FOR USE", kept out of git, and not in the media manifest.
- The 3-D options are evaluated in `docs/sprint-07/DEMO-PROTOTYPES.md`. No new framework was added.
- The requirement for a qualified technique review is unchanged.

**First-user review.**
- A new account starts empty. Sample history is off by default and labelled when turned on.
- The real-stack suite covers sign-up, unverified sign-in being refused, the email link, onboarding, a workout, persistence, sign-out and sign-in, a second browser and password reset.
- The usability issue found and fixed this sprint was the blank screen on a crash or a stale release.

### Test results (final code, `9530d18`)

| Check | Result |
| --- | --- |
| TypeScript | clean |
| Unit tests (Vitest) | 51 files, 677/677 |
| Coach rule evaluation | 528 run, 0 failed |
| Training simulation, 24 users × 10 weeks | 0 invalid, 0 failures |
| Held-out / Sprint 05 / review sets | 40/40 · 30/30 · 117/117 (deterministic and simulated) |
| Guest production build | OK |
| Browser e2e: coach card · workout player · ranges · responsive | 7/7 · 11/11 · 17/17 · 104/104 |
| Full local integration on real Supabase (Docker) | 11/11 stages. Includes migrations 1–16, real Auth and email, sync, consent, deletion, Coach Stop, the pause switch, the duplicate guard, and the SIMULATED live smoke test (one request, card, persistence, withdrawal). |
| Crash screen in a real browser (lazy chunk blocked) | "Aura-Up was updated" shown; one scrubbed report stored |

## IMPLEMENTED BUT UNVERIFIED

- The **live smoke test against a real provider** has run only against the local stub (labelled SIMULATED). The first REAL run needs the hosted app and a Groq key.
- **Groq structured output with our schema** (strict JSON schema) and **Gemini's** structured output on its OpenAI-compatible endpoint have not been tested. Each needs one live request.
- The **deploy workflow on GitHub's runners**: its logic is tested here, but it has never run against real Supabase or Cloudflare accounts.
- The **operator log lines in the Supabase dashboard**: they are written with `console.warn`, but have not been seen in a hosted log viewer.

## BLOCKED BY AUTHENTICATION

These need your sign-ins; I never need the values themselves.

| # | Where | What you do | Result |
| --- | --- | --- | --- |
| 1 | supabase.com | Sign in, create a free project, and create an access token | Project ref, publishable key, token |
| 2 | dash.cloudflare.com | Sign in and create an API token: Account · Cloudflare Pages · Edit | Account ID, token |
| 3 | brevo.com | Sign in, verify a sender (6-digit code) and generate an SMTP key | SMTP login and key |
| 4 | console.groq.com | Sign in and create an API key (free, no card) | `AI_API_KEY` |
| 5 | GitHub → repository Settings → Environments | Create `hosted` (deployment branch `deploy/hosted`) and paste the values from 1–4 plus `FRIEND_EMAILS` | – |

The full click-by-click list is in `docs/sprint-04/HOSTING.md` ("Your steps"). This session can't open GitHub's
settings, Supabase, Cloudflare, Brevo or Groq, and no step asks you to use a terminal.

## BLOCKED BY EXTERNAL APPROVAL

1. Push `a1d746d` to the Sprint 06 branch. This updates PR #8 and re-runs CI.
2. Merge PR #8 into `main`.
3. Push `claude/sprint-07-live-ai`, then open its PR.
4. Later, once the accounts exist: "create deploy branch" (a dry run that I check and report on), then "deploy", and
   then a single `[live-smoke]` run. That run is one real request on the free provider.

## REMAINING DEVELOPMENT

- **Nutrition: 0 of 68 foods verified.** The official references (USDA FoodData Central, and IFCT for Indian foods)
  can't be reached from this environment, so I could not check any value. Every food keeps its "approximate" label.
  The verification path, from source id to test to label change, is ready in `docs/sprint-06/NUTRITION-PROVENANCE.md`.
- **Exercise demonstrations.** The four prototypes need a qualified reviewer. Using them would also need a new
  `original_animation` source label (a small migration). The other 70 exercises have no clip at all.
- **Backups.** Supabase Free has none. Users can export their own data, but automated dumps need your choice of
  storage.
- **Groq's free-tier limits** (read on 2026-12-20: about 100 requests a day for the whole account) should be re-read
  on console.groq.com before inviting friends.
