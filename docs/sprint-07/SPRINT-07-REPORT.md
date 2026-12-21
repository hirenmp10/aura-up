# Sprint 06 finalization and Sprint 07 report

Date: 2026-12-21.

With your approval, both branches were pushed and PR #8 was merged into `development/ai-coach-latest`. Nothing was
deployed. No hosted service was changed, no AI provider was called, and nothing was bought. Every result below comes from
this build environment. Real services were replaced with a disposable local Supabase stack in Docker and a local
provider stub.

## Branches

| Branch | Head | State |
| --- | --- | --- |
| `development/ai-coach-latest` | `10bb9ab` | PR #8 merged (merge commit; tree identical to `a1d746d`). Setup verification and Integration had passed on `a1d746d`. |
| `claude/sprint-06-beta-readiness` | `a1d746d` | Kept. |
| `claude/sprint-07-live-ai` | `8dd5d26` on GitHub; AI verification and readiness changes on top, not pushed | Builds on `a1d746d`, so it merges into the dev branch without conflicts. Waiting for your approval to push and open its PR. |
| `main` | `261f238` | Unchanged. |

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

Its result is one verdict: OFFLINE, SIMULATED, CONFIGURED, PROVIDER_RESPONSE, LIVE_VERIFIED, UNKNOWN or FAILED.
The verdict never comes from a model's name. It comes from what the server declares and reports:
- **Explicit simulation.** A stand-in provider must be declared with `AI_SIMULATED=true`. It is then refused on any
  official provider address, and the hosted deploy can never set it.
- **Controlled addresses.** The function talks only to the official address of the named provider, a local Ollama,
  or an address the owner approved by exact host (`AI_ENDPOINT_APPROVED`). A stray `ANTHROPIC_BASE_URL`, a look-alike
  host, plain http or an unknown provider name leaves the Coach off. There is no fallback to another provider.
- **Provider identifiers.** Each reply carries the provider's request id and response id, read on the server from
  the response headers and body. Anything that looks like the key, markup or an oversized value is dropped.
- **LIVE_VERIFIED** needs all of: an official endpoint, a provider request id, the reported model matching the
  configured one, an explicitly authorised real run, and every check passing. Missing any one gives
  PROVIDER_RESPONSE with the reason. An old gateway without this metadata gives UNKNOWN.
- The app labels a simulated answer "Simulated AI answer (test stand-in)".

Cost guards (UNKNOWN keeps all of them):
- a browser-level cap of one request;
- an explicit `LIVE_SMOKE_CONFIRM=one-real-request` before any non-simulated request;
- refusal of anything but an official free-tier provider (Groq, Gemini) or a local Ollama unless
  `LIVE_SMOKE_ALLOW_PAID=yes`;
- at most one run a day, enforced by a local ledger and by the GitHub run history.

Duplicates: the same question sent again with a new request id is a new question and is answered; the same request id
sent twice gets 409 and never reaches the provider a second time. 28 regression tests cover misleading model names,
simulated endpoints, missing metadata, invalid replies and both duplicate cases.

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

**Beta readiness check** (`docs/sprint-07/BETA-READINESS-CHECK.md`) maps every review item to its evidence. It found and
fixed two problems:
- 14 px form fields on three screens would make iOS Safari zoom the page; touch screens now get 16 px fields.
- The hosted deploy never confirmed the friends-only hook; it now reads the setting back and stops if it is off.
The friends-only hook was also checked against real Auth locally for the first time, and a new phone check
(`scripts/e2e/mobile.mjs`) runs four phones in both orientations with touch input.

### Test results (final code)

| Check | Result |
| --- | --- |
| TypeScript | clean |
| Unit tests (Vitest) | 52 files, 704/704 |
| Coach rule evaluation | 528 run, 0 failed |
| Training simulation, 24 users × 10 weeks | 0 invalid, 0 failures |
| Held-out / Sprint 05 / review sets | 40/40 · 30/30 · 117/117 (deterministic and simulated) |
| Guest production build | OK |
| Browser e2e: coach card · workout player · ranges · responsive · phones | 7/7 · 11/11 · 17/17 · 104/104 · 112/112 |
| Full local integration on real Supabase (Docker) | 11/11 stages. Includes migrations 1–16, real Auth and email, sync, consent, deletion, Coach Stop, the pause switch, the duplicate guard, and the live smoke test against the declared stub (verdict SIMULATED, stub request id as evidence). |
| Friends-only hook on real Auth (scratch config) | empty list refuses all; listed friend accepted; stranger and plus-address refused |
| Crash screen in a real browser (lazy chunk blocked) | "Aura-Up was updated" shown; one scrubbed report stored |

## IMPLEMENTED BUT UNVERIFIED

- The **live smoke test against a real provider** has run only against the local stub (verdict SIMULATED). The first run that can reach LIVE_VERIFIED needs the hosted app and a Groq key.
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

Done: PR #8 (Sprint 06) merged into `development/ai-coach-latest` as `10bb9ab`; `main` is unchanged.

1. Push the AI verification and readiness changes to `claude/sprint-07-live-ai`, then open its PR into
   `development/ai-coach-latest`, and run Integration and Setup verification on it.
2. Merge that PR (not before review).
3. Later, once the accounts exist: "create deploy branch" (a dry run that I check and report on), then "deploy", and
   then a single `[live-smoke]` run. That run is one request on the free provider and can reach LIVE_VERIFIED.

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
