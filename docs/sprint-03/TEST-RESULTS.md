# Test results — Sprint 03

Run on 2026-12-20 in a Linux cloud sandbox (Node 22, Chromium 158 from the sandbox, Deno 2.9.9, PowerShell 7.7.1). All runs are offline: no real key, no paid request, no hosted service. "Simulated" means a scripted stand-in for the AI provider.

## Baseline reproduced before any change (`f696f5e`)

| Check | Codex reported | Reproduced |
| --- | --- | --- |
| `npm ci` | ok | ok |
| `npm test` | 406 passed (25 files) | 406 passed (25 files) |
| `npm run build` | ok | ok |
| `npm run coach:eval` | 528 executed, 0 failed | 528 executed, 0 failed |
| `npm run coach:simulate` (seed 427) | 720 generated, 448 completed, 1023 recommendations, 0 invalid | identical |
| `node scripts/check-sprint.mjs` / `--simulated` | pass | pass |
| media | 59 exercises, 0 playable videos | same |

## After Sprint 03 (`claude/sprint-03`)

| Check | Result | Notes |
| --- | --- | --- |
| `npx tsc --noEmit` | pass | |
| `npm test` | **434 passed, 27 files** | +28: `coach-planner.test.ts` (24), `secrets.test.ts` (2), tube-key sync in `database.test.ts` (1), CI port reservation in `integration-lib.test.ts` (1). Three existing tests were updated for intended changes (below). |
| `npm run build` | pass | `dist/` holds no provider key references (grep) |
| `npm run coach:eval` (Codex's 528 cases) | **528 executed, 0 failed** | unchanged semantics |
| `npm run coach:simulate` | identical to baseline | 720 / 448 / 115 / 157 / 1023, invalid 0, failures [] |
| `npm run coach:heldout` (new, 40 cases × 6 runs) | **deterministic 40/40, simulated 40/40** | first run before fixes: **35/40** deterministic, 40/40 simulated (see below) |
| `npm run coach:brief` | 17 brief requests answered | `evidence/brief-examples.md` |
| `node scripts/check-sprint.mjs` | **pass** | new step: ask → proposal → confirm → Home → reload; six widths 320–1366 without horizontal overflow |
| `node scripts/check-sprint.mjs --simulated` | **pass** | consent, failure, Stop, opt-out, withdrawal, retry, confirm + reload |
| `deno check` coach + account functions | pass | pinned SDK 1.23.0, supabase-js 2.120.0 |
| `scripts/diagnostics/sdk-smoke.ts` | **11/11 PASS** | SDK → adapter → gateway against a local stub, dummy key |
| `scripts/diagnostics/tls-check.ts` | reproduces `UnknownIssuer` without CA; passes with `DENO_CERT` | `evidence/tls-check.txt` |
| `scripts/diagnose-coach.ps1` (PowerShell 7.7.1, Linux) | runs; reports expected Windows-only misses (`node.exe`, `npm.cmd`) | `evidence/diagnose.txt`. **Not run on Windows PowerShell 5.1** |
| `npm run integration` (10 stages), this sandbox | **stage 1 passes; stages 2–10 blocked** | Environment: Supabase image CDNs return HTTP 403 under this sandbox's network policy. Preflight passes with `IT_CHROMIUM_PATH`. Not an app defect. |
| `npm run integration` (10 stages), GitHub Actions on `claude/sprint-03` | **10/10 PASS** (run #20, commit `c5f0405`) | Real Supabase stack, real Edge Functions, local provider stub, no secrets, no outbound AI calls. Runs #16–#19 failed first; see "CI runs on this branch" below. |
| Live Anthropic call | **not executed** | needs your authorisation (AI-INTEGRATION-REPORT §6) |

### Existing tests changed, and why

* `ai-gateway.test.ts`: a successful answer now also carries `meta {provider, model, ms}` (non-secret) so the app can show which model answered.
* `coach.test.ts`, "offers a specific preference…": `I dislike burpees. Remember that.` now yields `remember` **and** `avoid_exercise`, so the dislike actually reaches the generator. Both still need confirmation and nothing is saved without it.
* ~~`coach.test.ts`, "compares recorded sessions offline…"~~ — *correction (pre-merge review):* this test was **not** changed; `git diff f696f5e -- tests/coach.test.ts` shows only the burpees assertion above. The earlier bullet was wrong.
* `integration/02-functions-and-deletion.itest.mjs` and `integration/03-coach-cancellation.itest.mjs`: the Coach GET now includes `provider`/`model`, and the AI footer names the model (see "CI runs on this branch").
* `check-sprint.mjs`: "Compare my last three sessions" with no history used to expect the generic "Offline, I can show…" and now expects "no completed workouts recorded yet".

### CI runs on this branch

The integration workflow is manual (`workflow_dispatch`). It was dispatched on `claude/sprint-03` after you authorised the push.

| Run | Commit | Result | Cause | Fix |
| --- | --- | --- | --- | --- |
| #16 | `8bf8dc0` | stage 2 failed | POP3 could not bind host port 54426 ("address already in use") after the preflight had passed. The stack's ports 54420–54430 lie inside Linux's ephemeral range (32768–60999), so an outbound connection during image pulls can take one. Run #12 failed the same way. Environment, not app. | `8e2fd98`: the workflow reserves 54420–54430 (`net.ipv4.ip_local_reserved_ports`) before the preflight; a unit test keeps that range covering every stack port and the stub |
| #17 | `8e2fd98` | stages 1–8 pass, stage 9 failed | The real-stack test expected the Coach GET to return exactly `{configured: true}`; Sprint 03 adds `provider` and `model`. Test out of date, not a defect. | `b7336d3`: expect `{configured, provider: 'anthropic', model: 'synthetic-model'}` |
| #18 | `8e2fd98` | cancelled | Dispatch raced the push and picked the previous commit | re-dispatched |
| #19 | `b7336d3` | stages 1–9 pass, stage 10 failed | The stub's answer arrived, but the test looked for the exact footer "AI answer", which now reads "AI answer · <model>". Test out of date, not a defect. | `c5f0405`: assert "AI answer · synthetic-model"; match any AI footer when expecting none |
| **#20** | **`c5f0405`** | **10/10 PASS** | | |

Stage times in run #20: prerequisites 0.8 s, clean stack 35.7 s, connection details 1.0 s, 13 migrations 0.2 s, build and serve 2.3 s, functions without a provider 3.3 s, Auth/sync/Coach without a provider 53.1 s, functions against the stub 2.5 s, consent/isolation/deletion 4.8 s, Coach Stop 43.5 s.

What this proves: the Sprint 03 functions start in the real Edge Runtime with the pinned SDK and supabase-js imports (no `UnknownIssuer` where TLS is not inspected), migrations apply, sign-up/sync/consent/deletion and isolation hold, and Stop cancels the provider call. It does **not** prove anything about a real model: the provider is a local stub.

### Held-out evaluation: first-run misses (fixed afterwards)

| Case | Message | First-run result | Fix |
| --- | --- | --- | --- |
| h10 | swap out the last exercise please | no proposal | broader swap/replace verbs |
| h11 | can you change the final 3 exercises | no proposal | "final", "change" |
| h13 | please never give me burpees or mountain climbers again | no proposal | "never give me", "stop giving me" |
| h18 | how did my last 2 workouts compare | generic text | compare with the number before "workouts" |
| h39 | Tomorrow I'll be travelling, no equipment | proposed a session for **today** | requests about tomorrow no longer change today |

After these fixes the set has been used for development, so **40/40 is no longer a held-out score**. The honest held-out figure is 35/40 (87.5%). A fresh set written by someone else is the next step (REMAINING-WORK).

### What the evaluations do and do not measure

* **Deterministic (meaningful):** routing, slot extraction, the proposal type, whether the proposal passes the app's own safety/equipment/schedule checks, text grounded in logged data, no write before confirmation.
* **Simulated provider (meaningful for the app, not for a model):** proposals identical whether the provider succeeds, fails, times out or returns an invalid action; failures disclosed; no private fields; opt-out sends no draft, workouts or history; memory/food/safety requests make zero calls; requests within protocol bounds.
* **Not measured:** the quality, tone or factual discipline of a real model's wording. That needs the authorised live check and human review of real transcripts.
