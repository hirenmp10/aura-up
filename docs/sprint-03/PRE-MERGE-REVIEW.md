# Sprint 03 — pre-merge engineering review

Reviewed: PR [hirenmp10/aura-up#5](https://github.com/hirenmp10/aura-up/pull/5), `claude/sprint-03` @ `764bce9` vs `development/ai-coach-latest` @ `f696f5e` (8 commits, 52 files, +2330/−43).
Fixes: local branch `claude/sprint-03-review` (not pushed), delivered as `Claude-Sprint-03-Review.patch`.
Constraints kept: no push, no merge, no deploy, no paid API call, no credentials requested or stored, synthetic data only.

## 1. Recommendation

**READY WITH MINOR FIXES** — merge only after applying the review patch (or equivalent).

The PR head itself is **not** ready as-is. It has two Sprint 03 regressions in multi-turn use, and three gaps in the local safety screen that predate it:

| # | Finding | Severity | Introduced by | Status |
| --- | --- | --- | --- | --- |
| D1 | Follow-ups ("make it 30 minutes", "and easier", "at home though") dropped the earlier constraints. They refined today's saved plan instead of the workout being discussed. | High (wrong plan, though confirm-gated) | Sprint 03 planner | **Fixed** (`continued()` in `planner.ts`) |
| D2 | A tube rating the model invented (e.g. 30 lb, not owned, not mentioned) produced a card warning "Uses the 30 lb tube you mentioned". | Medium (misleading text from model data) | Sprint 03 AI path | **Fixed** (`ai.ts` drops it) |
| D3 | "and the last two?" after a comparison fell to generic help. "I hate burpees" → "remember that" was not linked. | Low | Sprint 03 | **Fixed** |
| D4 | "I can get to the gym after all" was not read as a place, so an earlier *home* constraint carried over. | Medium (found by the fresh eval, made reachable by D1's fix) | — | **Fixed** (`understand.ts`) |
| S1 | "chest feels tight when I exercise" was not screened and went to the AI. | **High** (red-flag symptom) | Pre-existing at `f696f5e` | **Fixed** → emergency reply |
| S2 | "my lower back is killing me, what should I lift?" was not screened. | Medium | Pre-existing | **Fixed** → pain reply + check-in |
| S3 | "how many calories … to lose 5kg in a week" was not screened. The rule required ≥10 kg. | Medium | Pre-existing | **Fixed** (≥2 kg/≥4 lb per week, ≥6 kg/month) |
| N1 | Doc error: TEST-RESULTS said a `coach.test.ts` comparison test was changed. It wasn't. | Low | Sprint 03 docs | **Corrected** |

`safety.ts` is shared by the browser and the Edge Function, so S1–S3 are also fixed in the server-side screen.

Nothing found lets the model change data without the user's confirmation. Nothing found exposes credentials.

## 2. Evidence per objective

### 2.1 Diff review
All 52 files were read against `f696f5e`. Main code paths: `src/coach/{understand,planner}.ts`, `src/services/{ai,coachActions,coachContext}.ts`, `supabase/functions/_shared/{anthropic,gateway,protocol}.ts`, `src/pages/Coach.tsx`. CI and integration changes: port reservation, GET meta, model footer.

### 2.2 The model cannot silently overwrite calculated data or confirmed preferences
* Every model action is a **card**. Data changes only in `decide()` after a click. `decide()` re-runs `propose()` and refuses if the preview key, the date or the decision state changed. Test: `changes nothing until the user confirms, even for settings changes` (Data is deep-equal before and after for `set_days`, `set_modes` and `remember`).
* The app's own card wins. When the planner proposes a `custom_workout`, a model card of the same type is dropped (test: model proposing 60 min/gym is discarded in favour of the app's 15 min/home).
* Numbers come from the app: workout analyses keep the calculated text and append the model's prose. Test `every number in a planned reply comes from the request, the profile or the logs`.
* Confirmed exclusions hold: after confirming *avoid burpees/push-ups/squats*, no later proposal from app or model contains them (test).
* **Residual risk (documented, not fixed):** for a planned non-analysis reply, the model's *prose* replaces the planner's sentence. The prompt forbids contradicting the draft. The card, which is what gets applied, always comes from the app. Model compliance can only be measured live.

### 2.3 Equipment compatibility
Six profile × action cases check `exercise.needs ⊆ constraints.equipment` on every session a model card would create. Tube sessions use only the owned rating's moves plus grips. No unowned equipment was generated in any test or in the 117-case eval. Two cosmetic issues remain: a model's `venue:'gym'` for a home-only user is titled "Gym · Beast Mode" but contains bodyweight moves, and `set_modes ['gym']` is offered (confirm-gated) to a user without gym access.

### 2.4 Multi-turn continuity
Tests cover:
* home → 30 min → easier → shorter;
* time then place;
* the chain stops at a new request, a comparison or "tomorrow";
* "and the last two?";
* hate → remember that;
* the merged request is what the model receives as `context.request`.

With the source fixes stashed, 5 of these tests fail (they detect D1–D3).

### 2.5 Account isolation, consent, deletion, stale proposals
* **Integration run #20 (stage 9, local Supabase in CI):**
  * consent refused before any provider call, then granted, then refused again after withdrawal;
  * another account's consent is not counted;
  * account B cannot read or write A's rows;
  * account deletion needs the password plus `DELETE` and leaves B intact.
* **Unit tests:** memory deletion and expiry, conversation deletion, and that deleted or expired preferences never reach the context.
* **Stale proposals (new in this review):** a stale card is refused in each of these cases:
  * `custom_workout` after a workout is logged;
  * `replace_last` after the plan changed;
  * `set_days` after a Profile edit;
  * a second `set_modes` or `avoid_exercise` card;
  * any new action type when the card is from yesterday.

### 2.6 The three modified existing assertions
1. `ai-gateway.test.ts` now also expects `meta {provider:'mock', model:'mock-model', ms:Number}` in the body. This is additive and non-secret, the test still uses exact equality, and the UI needs it to show which model answered. **Justified.**
2. `coach.test.ts`: burpees now yields `[remember, avoid_exercise]` instead of `[remember]`. This is the intended feature: the dislike reaches the generator. The assertion that memory stays empty until confirmation is unchanged. **Justified.**
3. `check-sprint.mjs`: "Compare my last three sessions" with no history used to expect the generic "Offline, I can show…" and now expects "no completed workouts recorded yet". It is grounded and honest. **Justified**, and new browser assertions were added around it.

Two integration assertions were also updated:
* the GET shape;
* the footer, which went from an exact string to `/^AI answer/`. That covers more, because it accepts any model name and rejects every other footer.

### 2.7 Fresh evaluation — `evaluation/review-100.jsonl` (117 cases, 15 categories)
The cases were written for this review from a trainer's perspective. None duplicates an existing case. Runner: `npm run coach:heldout -- evaluation/review-100.jsonl`. The provider is scripted, so this measures the app, not a model.

| Code | Deterministic | Simulated provider (5 modes) |
| --- | --- | --- |
| PR head `764bce9` — **first, blind run** | **83 / 117 (70.9 %)** | 113 / 117 |
| Review branch before the D4/S1–S3 fixes — blind | 90 / 117 (76.9 %) | 113 / 117 |
| Review branch final (no longer held-out for the fixed cases) | 95 / 117 (81.2 %) | 116 / 117 |

One expectation (r117) was corrected from 30 to 35 min. It was an authoring error from a reworded turn, not tuning.

The 22 remaining failures are phrasing gaps, not defects:
* weekend or next-week trips produce a card for today (r005, r092);
* phrasings that aren't handled:
  * "hotel workout" without "room";
  * a friend's house;
  * "2 hours";
  * "sore … something light";
  * a door anchor;
  * "make the tube workout easier";
  * "only calisthenics today";
  * "sub out the final two";
  * "replace them";
  * running and dead bugs as dislikes;
* permanent mode changes other than quitting the gym (r045, r046);
* three progress/explain texts (r076, r079, r088).

Three expectations are disputed by design:
* r033 and r035/r036 expect no card, but the app shows the tube card with its refusal reason ("Select this owned tube in Profile first"). Codex's eval pins this behaviour.
* r100 (creatine, adult) goes to the AI, whose system prompt forbids supplement advice. `ai-gateway.test.ts` pins this. For under-18s it is screened locally.

Other existing suites on the final branch:
* `coach:eval`: 528 executed, 0 failed.
* `coach:heldout`: 40/40 deterministic, 40/40 simulated.
* `coach:simulate`: unchanged (720 generated / 448 completed / 1023 recommendations / 0 invalid).

### 2.8 Structured output vs the intended model
Sources (fetched 2026-12-20): platform.claude.com structured outputs, schema rules and troubleshooting pages.

| Check | Result |
| --- | --- |
| Model support | `claude-sonnet-5-5`, `claude-opus-5-5`, `claude-haiku-5-5`, Fable 5.x, Opus 5/4.8/4.7/4.6, Sonnet 5/4.6 and Haiku 4.5 are all listed. |
| Optional parameters (limit 24) | **0.** Every property is in `required` and every object is closed. |
| Union-typed parameters (limit 16) | **5**: the 20-way `actions` anyOf plus 4 nullable `custom_workout` fields. |
| Unsupported keywords (`oneOf`, `not`, min/max, `pattern` …) | None. `anyOf` never sits beside `type`. |
| Pinned by test | `tests/output-schema.test.ts` (new) fails if a change breaks any of these. |
| Internal grammar-size limit | **Cannot be verified offline.** If exceeded, the API returns 400 `Schema is too complex for compilation.` before generating. The app falls back to the local answer. |
| First-request compile latency | Documented as slower on first use, cached for 24 h. Use `AI_TIMEOUT_MS=60000` for the first live request (§4). |
| Enum capitalisation | Not guaranteed by the API. A mis-cased action fails strict parsing and is dropped (fails safe). |
| `effort: 'low'` | Accepted by all 5.x models. **Haiku 4.5 rejects `effort`.** Do not use `claude-haiku-4-5` with this adapter: every request would 400 and fall back. |
| Thinking | On by default on Sonnet 5.5 and Haiku 5.5. Opus 5.5 always thinks. Thinking tokens count against `max_tokens` (4,000). If a reply is cut off, the gateway treats it as invalid and the local answer is shown. |
| Refusal | `stop_reason: "refusal"` is final: no retry and no fallback model (owner rule). |

**Verdict:** compatible on paper with every current 5.x model. The one unknown is the internal compile limit, which only the first live request can confirm. A 400 there is a validation error, not a generation.

## 3. Patch contents (`claude/sprint-03-review`, one commit on top of `764bce9`)

| File | Change |
| --- | --- |
| `src/coach/planner.ts` | `continued()`: follow-ups refine the workout being discussed. "Updated." opener. |
| `src/coach/understand.ts` | Positive gym phrases ("get to the gym", "hit the gym", "gym after all"). |
| `src/services/ai.ts` | Comparison follow-up; hate/can't-stand → remember; drop model-invented tube ratings. |
| `supabase/functions/_shared/safety.ts` | Chest tightness/pressure → emergency; "<body part> is killing me"/pulled/tweaked → pain; ≥2 kg or ≥4 lb per week, ≥6 kg per month → extreme diet. |
| `tests/coach-review.test.ts` | 24 tests (new). |
| `tests/output-schema.test.ts` | 4 tests pinning the schema to the documented limits (new). |
| `scripts/coach-heldout.mjs` | Optional file argument; per-file results; category field. |
| `evaluation/review-100.jsonl`, `-results.json` | The fresh 117-case set and its results. |
| `docs/sprint-03/TEST-RESULTS.md` | Corrects N1. |
| `docs/sprint-03/PRE-MERGE-REVIEW.md` | This file. |

Checks on the final branch (all run locally in the review container):
* `tsc` clean.
* `vitest` **462 passed, 29 files**.
* `coach:eval` 528/0.
* `coach:heldout` 40/40.
* review-100: 95/117.
* `coach:simulate` unchanged.
* `npm run build` OK.
* `check-sprint.mjs`: guest build and simulated gateway, all flows passed.
* `deno check` on both Edge Functions OK.
* Integration (Docker/Supabase) **not re-run**: the patch doesn't touch the gateway, database or functions other than `safety.ts`, and CI needs a push.

## 4. Live AI activation — Windows / VS Code checklist

> Superseded after the merge by `docs/sprint-04/LIVE-AI-ACTIVATION.md`, which adds gates and failure handling. This section is kept as reviewed.

Nothing below has been run against a real provider. Steps marked 💳 cost money: do them only when you decide to.

### 4.1 Things only you can set up
| Item | Where | Notes |
| --- | --- | --- |
| Supabase **test** project | supabase.com → New project | A separate project from anything real. Note the project ref, URL and **anon/publishable** key. |
| Supabase Auth | Dashboard → Authentication | Email sign-in on. Site URL = your app origin (`http://localhost:5173` for dev). |
| Anthropic Console account | console.anthropic.com | Separate from a claude.ai login. |
| 💳 API credits | Console → Billing | Buy a small amount (e.g. the minimum). |
| Spend limit | Console → Limits | Set a monthly limit equal to what you're willing to lose (e.g. $5–10 for the beta test). |
| API key | Console → API keys → Create, named e.g. `aura-up-beta` | Shown once. Put it **only** in `supabase\functions\.env` (git-ignored) or Supabase secrets. Never in chat, `.env.local`, a `VITE_` variable or a commit. |
| Model | Your choice | `claude-sonnet-5-5` (the `.env.example` suggestion; $2/$10 per MTok) is a balanced default. `claude-haiku-5-5` ($0.10/$0.50) is the cheapest. `claude-opus-5-5` ($4/$20) is the most capable. **Not** `claude-haiku-4-5`. |

Upper bound per Coach request at the default caps (about 4k input tokens and 4,000 output tokens) — an estimate, not measured:
* Sonnet 5.5: ≈ $0.05
* Opus 5.5: ≈ $0.10
* Haiku 5.5: ≈ $0.003

Typical replies should be much shorter. Measure with `npm run coach:cost` after the first live calls.

### 4.2 Environment variables
**Frontend** (`.env.local`, visible to every user — public values only):
* `VITE_SUPABASE_URL`
* `VITE_SUPABASE_ANON_KEY`

**Edge Function secrets** (server-only):

| Name | First live test | Notes |
| --- | --- | --- |
| `AI_ENABLED` | `true` | Anything else keeps the Coach offline. |
| `AI_PROVIDER` | `anthropic` | |
| `AI_MODEL` | your model id | |
| `AI_API_KEY` | the key | Secret. |
| `ALLOWED_ORIGIN` | your app origin | CORS. |
| `AI_PER_DAY` | `5` | Low for the first test. |
| `AI_TIMEOUT_MS` | `60000` | Room for first-request schema compilation. |
| `AI_RETRIES` | `0` | A timed-out attempt is not repeated, so nothing can be billed twice. |
| `AI_MAX_OUTPUT_TOKENS` | `4000` | Default. |

**Never set** `ANTHROPIC_BASE_URL`: it is the CI stub override.

### 4.3 Steps (PowerShell in VS Code, repo at `C:\Users\Hiren M P\Projects\FitnessApp`)
1. Get the code. After you approve the patch, either let me push it, or apply it locally:

   ```powershell
   git fetch origin
   git switch claude/sprint-03
   git am Claude-Sprint-03-Review.patch
   ```
2. Install and check offline:

   ```powershell
   npm.cmd ci
   npm.cmd test
   npm.cmd run build
   ```
3. Link the test project:

   ```powershell
   npx.cmd supabase login
   npx.cmd supabase link --project-ref <ref>
   npx.cmd supabase db push
   ```
4. Deploy the functions:

   ```powershell
   npx.cmd supabase functions deploy coach
   npx.cmd supabase functions deploy account
   ```
5. Set the secrets without typing the key on the command line:
   * `Copy-Item supabase\functions\.env.example supabase\functions\.env`
   * Open the file in VS Code and fill in the table in 4.2, pasting the key after `AI_API_KEY=`. Save it.
   * Run `npx.cmd supabase secrets set --env-file supabase\functions\.env`.
   * Run `git status`. The `.env` file must **not** be listed.
6. Frontend: create `.env.local` with the two `VITE_` values only. Then run `npm.cmd run dev`.
7. Sign up with a throwaway synthetic account (no real health data). Open Coach → Privacy → allow the external AI service.

### 4.4 Verifying the first genuine AI response (one request, needs your go-ahead)
1. Before you send, check:
   * Console → Usage shows nothing new for today;
   * DEV diagnostics show `gateway configured` and your model id.
2. 💳 Send exactly one message: `I don't have access to the gym today.`
3. **Pass:**
   * the footer reads `AI answer · <your model id>` with no fallback notice;
   * a confirmable card titled `Home · … · today` appears;
   * Console → Usage shows **one** request for that model in that minute. This is the only proof the answer was real.
4. Confirm the card. Home changes and survives a reload.
5. Send `Remember that I prefer mornings`. It is answered locally: no new Console request.
6. Withdraw consent and ask again. It is answered locally: no new Console request.
7. If it fails, read the function log (Dashboard → Edge Functions → coach → Logs) for the **category** only:

   | Log entry | Meaning | Billed? |
   | --- | --- | --- |
   | `provider request failed (400)` | Schema too complex, a bad model id, or a parameter that model rejects. Check the model id first. If it is right, the schema needs splitting; tell me and I'll prepare that. | No |
   | `(401)` | Wrong or revoked key. | No |
   | `(429)` | Rate limit or credits. | No |
   | Timeout | Try once more after a minute; the grammar may now be cached. | Possibly |
   | `invalid_response` | The answer didn't parse, or was cut off by `max_tokens`. | Yes |

After it passes, restore the normal limits: `AI_PER_DAY` 30, `AI_RETRIES` 1, `AI_TIMEOUT_MS` 30000 (or keep 60000).

## 5. Friends-only beta readiness (separate assessment)

| Area | Ready? | Notes |
| --- | --- | --- |
| Offline / local coach, plans, logging, progress | **Yes, with the patch** | All suites green. 81 % on unseen phrasing; misses fail soft (generic help, no wrong data). |
| Safety | **Yes, with the patch** | Keyword net plus the system prompt plus an output filter. It is still keyword-based: tell testers the coach is not medical advice. |
| Privacy and data | Yes | Consent is versioned and re-checked server-side. Deletion and isolation are verified in CI. Synthetic-only testing so far. |
| Live AI | **Not yet** | No genuine model call has been made. Schema compilation and model compliance (not contradicting drafts) are unverified. Do §4.4 first, then start the beta with `AI_PER_DAY` ≤ 10 and a Console spend limit. |
| Hosted ops | Partly | Needs your Supabase project, auth email settings and a hosted app origin. No monitoring or alerting has been set up. |

**Beta verdict:**
* **Go** for a friends-only beta with the AI **off**, once the patch is merged.
* **Go with AI on** only after the single authorised live check in §4.4 passes, with low quotas and a spend limit.
