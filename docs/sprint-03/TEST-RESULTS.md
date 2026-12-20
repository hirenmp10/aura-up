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
| `npm test` | **432 passed, 27 files** | +26: `coach-planner.test.ts` (23), `secrets.test.ts` (2), tube-key sync in `database.test.ts` (1). Three existing tests were updated for intended changes (below). |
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
| `npm run integration` (10 stages) | **stage 1 passes; stages 2–10 blocked** | Environment: Supabase image CDNs return HTTP 403 under this sandbox's network policy. Preflight passes with `IT_CHROMIUM_PATH`. Not an app defect. GitHub Actions runs #13–#15 (earlier commits, e.g. `627358d`, same unversioned SDK import) passed. **CI has never run on `f696f5e` or on this branch.** |
| Live Anthropic call | **not executed** | needs your authorisation (AI-INTEGRATION-REPORT §6) |

### Existing tests changed, and why

* `ai-gateway.test.ts`: a successful answer now also carries `meta {provider, model, ms}` (non-secret) so the app can show which model answered.
* `coach.test.ts`, "offers a specific preference…": `I dislike burpees. Remember that.` now yields `remember` **and** `avoid_exercise`, so the dislike actually reaches the generator. Both still need confirmation and nothing is saved without it.
* `coach.test.ts`, "compares recorded sessions offline…": the comparison line format is now `date · N completed sets · min · name · volume`. The assertion on dates, order and excluded demo/planned work is kept.
* `check-sprint.mjs`: "Compare my last three sessions" with no history used to expect the generic "Offline, I can show…" and now expects "no completed workouts recorded yet".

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
