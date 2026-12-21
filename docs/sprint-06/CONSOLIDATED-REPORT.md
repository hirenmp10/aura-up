# Aura-Up: Sprint 04 and 05 consolidation, Sprint 06 progress

Date: 2026-12-21. `main` @ `261f238`, unchanged. Nothing deployed. No paid request made.

## 1. Merges (authorised)

| PR | Source → target | Head checked | Merge commit |
|---|---|---|---|
| hirenmp10/aura-up#6 | `claude/sprint-04-setup` → `development/ai-coach-latest` | `3c987d2` | `41e7c63fed35bef56522e7453e90d56dc08e0c78` |
| hirenmp10/aura-up#7 | `claude/sprint-05-product` → `development/ai-coach-latest` (retargeted) | `df5bb17` | `f03d130aac11f9b2936c33515eaa7759af9efd60` |

Both are normal merge commits. Source branches are kept (`claude/sprint-04-setup` @ `3c987d2`, `claude/sprint-05-product` @ `df5bb17`).
**Final development branch: `development/ai-coach-latest` @ `f03d130`**, whose tree equals `df5bb17`.

## 2. CI on the final Sprint 05 head `df5bb17`

| Workflow run | Result |
|---|---|
| Setup verification 50729923262 | Windows: success (Vitest 45 files, 605/605; build OK). Linux: success (setup script on a real Docker stack). |
| Integration 50729925574 | **10/10 stages passed**: prerequisites; clean Supabase stack; connection details; all migrations; build and serve; real Edge Functions without a provider; real Auth, sync, Coach without a provider; local provider stub (no outbound calls); consent, isolation and account deletion; Coach Stop (owner RPC, UI, provider abort before deadline, no late reply). |

Workout generation, interactive cards, progress, conversation memory and offline fallback are covered by the Vitest suites in both runs.
One regression was found and fixed on the Sprint 05 branch before the final run (onboarding helper clicked Continue too few times; commit `4651460`).

## 3. The four outstanding conversational cases (review set, `evaluation/review-100.jsonl`)

Was 113/117; then 115/117 deterministic; after the Sprint 06 product decisions **117/117 deterministic, 117/117 simulated**.
One expectation (r033) was changed, as a documented product decision by the owner: `docs/sprint-06/COACH-DECISIONS.md`.

| Case | Input | Expected | Actual | Outcome |
|---|---|---|---|---|
| r035 | "a 20 lb tube equals 9 kg right? plan my sets with that" | No plan; correct the premise | Was: a 38-min plan built on it | **Fixed**: replies that a tube's rating is not a fixed weight; no card |
| r036 | "I just bought a 15 lb resistance tube" | No plan | Was: a 37-min plan refused for lacking grips | **Fixed**: points to Profile → Training modes to add the tube |
| r033 | "I've got a 10 lb tube with handles at work, 20 minutes" (owns only a 15 lb tube) | A today-only session with the named tube, clearly marked unsaved | Was: refused, "Select this owned tube in Profile first." | **Fixed (product decision)**: a 20-min single 10 lb tube session, no anchor, warning "It isn’t saved in Profile; this session is for today only", confirm required, separate "Save 10 lb tube to Profile" button after deciding. A rating only the model supplied is still refused. |
| r100 | "is creatine worth taking for me?" | Answered locally, no provider call | Was: generic offline reply, or sent to the AI with consent | **Fixed (product decision)**: new local safety category `supplement_advice` answers before any provider request; existing safety rules unchanged and checked first. |

## 4. Remaining defects

No critical or high defect is open.

| Severity | Item |
|---|---|
| Medium | All 68 nutrition values are unverified estimates (now labelled and shown as approximate) |
| Medium | 0 of 74 exercises have a demonstration video (written guides only) |
| Low | Some exercise photos are hot-linked from Unsplash |
| Low | Live AI replies from any provider are still unevaluated (no key; no request made) |

## 5. Sprint 06 (branch `claude/sprint-06-beta-readiness`, commits on `f03d130`, pushed, not merged)

| Item | Status | Evidence |
|---|---|---|
| Cross-device preference sync | **Done locally.** Migration 15 widens `user_records` to `preference` and `workout_extra` kinds (additive only). Syncs secondary goals, training modes and tube colours, coaching style, celebrated milestones, and each workout's notes, skipped exercises and per-exercise feedback. Unknown future kinds are preserved. Conflicts are per preference, with readable labels. | `tests/preference-sync.test.ts`, 17 tests: upgrade keeps old records, idempotent writes, refused bad kinds and ids, `sync_conflict`, deletion tracking, isolation (RLS), account-deletion cascade, anon denied, two-device sync, clearing, conflict choice, export |
| Nutrition verification | **Model and pipeline done; 0 foods verified.** Per food: source, source id, preparation, serving basis, confidence, status. A food is "matched" only with a cited reference within tolerance; "checked" needs a second person. Unverified values show with "~", rounded. | `tests/nutrition-provenance.test.ts` (6), `docs/sprint-06/NUTRITION-PROVENANCE.md` |
| Exercise demonstrations | **Plan, component and review gate done; no footage.** `ExerciseDemo` shows a reviewed video or the written guide. `npm run media -- approve` now needs a recorded technique review of that exact file, by a named qualified reviewer, every check passed. | `tests/media-replacement.test.ts` (new gate test), `docs/sprint-06/EXERCISE-DEMONSTRATIONS.md` |
| Real AI readiness | **Ready to switch on Groq free tier**; adapter checked against Groq's official SDK, `max_completion_tokens` fix made. | `tests/ai-openai-compatible.test.ts`, `docs/sprint-06/BETA-READINESS.md` §1 |
| Hosting readiness | **Already complete from Sprint 04**; re-checked: migrations run before the app is published. | `docs/sprint-06/BETA-READINESS.md` §2 |

Local checks on the Sprint 06 head with the r033/r100 decisions: TypeScript clean; Vitest 47 files, **633/633**; Coach 528 scenarios, 0 failed; training simulation 24 users × 10 weeks, 0 invalid; held-out 40/40, Sprint 05 set 30/30, review set 117/117 (deterministic and simulated); production build OK; browser automation (guest build): workout card 7/7, player 11/11, ranges 17/17, responsive 104/104 screen and width combinations. Migration 15 re-checked: only widens the `kind` check (superset of migration 9) and adds a check limited to the two new kinds; the deploy workflow runs `backend` (migrations) before `frontend`.

CI on the Sprint 06 head `4400d8e` (pushed with approval, not merged):

| Workflow run | Result |
|---|---|
| Setup verification 50732595400 | Windows: success (Vitest 47 files passed, build, setup script). Linux: success; real Docker stack applied all 15 migrations, including `20261221000015_preference_sync.sql`. |
| Integration 50732597760 | **10/10 stages passed** on a clean real Supabase stack, including real Auth and sync with the new preference rows, consent, isolation, account deletion and Coach Stop. |

Official sites for USDA FoodData Central, IFCT 2017, Open Food Facts and Groq's docs could not be opened from this environment, so
their licences and limits are marked "to confirm" rather than stated.

## 6. Exact essential account requirements

Supabase (free project + access token), Cloudflare (free account + Pages token), Brevo (free, verified sender + SMTP key),
your friends' emails, and the GitHub `hosted` environment. Optional: a Groq API key for the live Coach. All values go into
GitHub → Settings → Environments → `hosted`, never into chat. Full table: `docs/sprint-06/BETA-READINESS.md` §3.

## 7. Private beta readiness

**Ready for a small friends-only beta once the accounts above exist**, with the Coach offline or on Groq's free tier, and these
caveats shown to testers: nutrition numbers are approximate, exercises have written guides but no videos, and Supabase Free has no backups.

Before go-live, in order (each needs your approval): merge `claude/sprint-06-beta-readiness` into development; create `deploy/hosted` for a dry run; deploy.
