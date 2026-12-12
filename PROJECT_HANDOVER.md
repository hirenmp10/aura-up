# FitnessApp: project handover

Mobile-first fitness app: React, TypeScript, Vite, Tailwind, Zustand, React Router, optional Supabase. Works fully offline in guest mode.

## Architecture overview

```
React screens → Zustand store (one per owner, saved in localStorage)
                  ├─ pure engines: training, nutrition, reports, reminders (offline)
                  ├─ sync engine ⇄ Supabase Postgres (row level security, SQL functions)
                  └─ coach → Edge Function `coach` → AI provider (not connected)
                     account deletion → Edge Function `account`
Service worker: caches the app's own files only.
```

The app works with no backend at all. Supabase and AI are optional layers.

## Commands

Install:

```bash
npm install
npm run fetch-model   # once, for camera tracking
```

Develop:

```bash
npm run dev           # http://localhost:5173
npm run build         # type check + production build
npm run preview       # serve the build (the service worker only runs here)
```

Test:

```bash
npm test              # vitest, including the real SQL migrations run in PGlite
npx tsc --noEmit      # type check (covers src/, not tests/)
npm run integration   # real Supabase stack in Docker (see Real-stack integration check)
```

## Environment variables

| Where | Variables |
| --- | --- |
| App (`.env.local`, public) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Both optional |
| Edge Functions (`supabase secrets set`, secret) | `ALLOWED_ORIGIN`, plus the `AI_*` list under AI coach |
| Supplied by Supabase | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |

`.gitignore` excludes `.env*` (except the example) and data exports.

## Layout

| Path | Contents |
| --- | --- |
| `src/engine/` | Pure, deterministic training logic (no React, no network) |
| `src/store/` | Zustand store; `training.ts` holds the plan and recommendation transitions |
| `src/components/training/` | Dashboard cards and progress insights |
| `src/vision/` | Camera pose tracking (see Live Trainer) |
| `src/data/exercises.ts` | 59 exercises with equipment, movement pattern and stressed body areas |
| `src/nutrition/` | Pure nutrition logic: estimates, dietary rules, meal planner, coach answers |
| `src/data/foodDb.ts`, `ingredients.ts`, `mealTemplates.ts` | Food catalogue, illustrative prices, meal combinations |
| `src/components/nutrition/` | Meal plan, shopping, history and setup screens |
| `src/services/` | Storage, Supabase, sync, exercise media, coach (`ai.ts`, `aiGateway.ts`, `coachContext.ts`, `coachActions.ts`) |
| `supabase/functions/` | Edge Functions `coach` and `account` |
| `src/sw.js` | Service worker (file list filled in by `vite.config.ts`) |
| `supabase/migrations/` | Versioned SQL |
| `tests/` | Engine, store, sync, isolation and guest tests |

## Algorithms

**Constraints** (`constraints.ts`). Profile, preferences and recent pain become hard limits: available equipment, level, intensity, body areas to avoid, impact, maximum training days.
- Under 18: no advanced level or hard intensity, at most 4 days, no calorie deficit, progression by reps rather than weight.
- 65+: no high-impact moves.
- A health condition (selected, or detected in the note): beginner, light, 3 days, advice to see a doctor.
- Body areas are chosen explicitly in the profile. The free-text note is parsed for negations ("no knee problems"); unclear mentions are protected until the user answers a yes/no question.
- Missing or invalid data falls back to the most cautious value.
- Pain from check-ins applies for 3 days; discomfort from workout feedback for 14.

**Generator** (`generator.ts`). Goal and day count choose a weekly split. Each session fills movement-pattern slots with the best allowed exercise (favourites, level, goal, variety), sets reps and rest from goal and intensity, and trims to the session length. Each exercise records why it was chosen. Adds warm-up, cooldown and recovery days.

**Editing** (`modify.ts`). Shorten, make easier (one set fewer, +30 s rest, about 10% less weight), substitute, rebuild without equipment.

**Scheduling** (`schedule.ts`). One session per day and no more than 3 training days in a row. Only the most recent missed session is offered for rescheduling.

**Readiness** (`readiness.ts`). Weighted self-report: sleep 25, energy 25, sleep quality 15, soreness 15, stress 10, motivation 10. 70+ normal, 50+ reduced, 30+ light, otherwise rest. Pain caps at reduced; warning symptoms force rest with care guidance.

**Adaptation** (`adaptive.ts`). Nothing changes until the user accepts.
- Overload: two sessions at the same weight, all sets at target reps, both rated difficulty and fatigue 3 or lower with no discomfort. +1 kg under 20 kg, otherwise +2.5 kg. A user's own edit is capped at 10% above the suggestion.
- Deload: two hard sessions well short of target reps.
- Volume: one set fewer when recent fatigue or difficulty is high.
- Plateau: no improvement in the last 3 of 5+ sessions suggests a variation.
- Also: discomfort, 4+ day streak and short-sleep advice.

**Progress** (`analytics.ts`). Demo records are excluded from records, recommendations and synced summaries; charts that include them show a demo banner. Percentages are withheld when there is too little data (trends need 3 sessions, weight trend 3 weigh-ins over 14 days). No predictions. Target weights below BMI 18.5 are not tracked.

**Coach** (`coach.ts`). Keyword intent matching over the user's own data, labelled in the UI as rule-based. Pain or symptom questions always get safety guidance.

**Plan edits.** Edited, moved and skipped days survive regeneration, and accepted set-count changes and swaps are re-applied. Rebuild previews what will change; edited days that now break a limit are listed before anything is overwritten.

## Nutrition

- **Estimates** (`estimate.ts`): Mifflin–St Jeor (adults), Schofield (under 18), activity multipliers; sources are listed in the app. Fat loss is at most 15% or 400 kcal, never below resting energy or 1200 kcal. No deficit or surplus for under-18s, pregnancy, medical conditions or eating-disorder concerns; the last also hides calorie figures.
- **Foods** (`foodDb.ts`): per 100 g, household portions, diet class, Jain flag, allergens, raw/cooked. Each is marked "typical" or "recipe estimate". **Values were entered as approximations and have not been verified** against IFCT 2017 or USDA.
- **Hard rules** (`restrictionReason`): diet and allergies. Custom foods with unknown allergens are never planned for someone with an allergy. The food log still lets people record anything they ate, with a warning.
- **Planner** (`planner.ts`): deterministic. Scores meal templates by energy, protein, budget, variety and favourites; keeps locked and eaten meals; swaps in cheaper meals when over budget; reports what it cannot satisfy.
- **Prices** are illustrative INR per kg, editable in the Shop tab.
- **Future providers** (`services/foodProviders.ts`): interfaces for photo, barcode, text and external database. All `null`.

## Live Trainer (camera tracking)

Route `/live`, lazy-loaded. Entry: Workouts, or "Track with camera" in a planned session.

### Supported exercises

| Exercise | Camera | Counts when | Observations |
| --- | --- | --- | --- |
| Squat | side | knee ≈100°, then stands | chest dipping |
| Push-up | side | elbow ≈95°, then straight | hips out of line |
| Bicep curl | side | elbow ≈60°, then straight | elbow drifting, body swing |
| Lunge | side | both knees bend, then straighten | torso lean |
| Shoulder press | front | both arms nearly straight overhead | uneven arms |
| Lateral raise | front | both arms ≈75° from the body | too high, bent elbows |
| Jumping jack | front | arms up and feet apart, then closed | none |
| Sit-up | side | torso ≈60° from floor, then down | none |
| Plank (timed) | side | time while body line ≥158° | hips sagging |

Calf raises are **not** supported: heel movement is too small to track reliably.

### Architecture (`src/vision/`)

`camera.ts` (stream) → `detector.ts` (MediaPipe) → `loop.ts` (one self-pacing loop, 4–30 fps) → `tracker.ts` (smoothing, visibility, state machine) → `pages/Live.tsx`. `components/live/usePoseCamera.ts` owns and releases the camera and model. `speech.ts` is the optional voice. `store/live.ts` saves confirmed sets.

### Detection logic

Each exercise turns joint angles into `progress` (0 start, 1 full). A rep needs: the starting position held 200 ms → progress ≥1 → back to ≤0.2, taking at least its minimum time. Reaching 0.45 but not 1 is a partial. Gaps under 600 ms are ignored; longer loss, a pause or a stall discards the rep in progress. Frames with a needed joint below the minimum visibility or outside the picture are not measured.

### Model dependencies

- `@mediapipe/tasks-vision` (bundled WebAssembly, about 15 MB, downloaded only when the camera is first used).
- The model is **not in the package**. Run `npm run fetch-model` once to save `pose_landmarker_lite.task` (about 6 MB, from Google) to `public/models/` before `npm run build`. Without it the app says so and offers manual counting.

### Privacy

Frames are processed in the page; nothing is recorded or uploaded. Only sets the user confirms are saved (as ordinary workouts; plank seconds go in `reps`). Live Trainer only appends to workouts it created. MediaPipe tries to post usage statistics to `odml.pa.googleapis.com`; `privacy.ts` blocks that. Check this again after upgrading the package.

### Adding an exercise

1. Add an `ExerciseSpec` to `src/vision/exercises.ts` (joints, view, instructions, `measure`) and list it in `SPECS`.
2. Make sure its `libraryIds` exist in `src/data/exercises.ts` (new ones need a migration).
3. Add a synthetic pose to `tests/poses.ts` and tests to `tests/vision.test.ts`.
4. Try it with real people and tune the thresholds.

### Accuracy and real-device testing

**Counting has only been tested with synthetic stick figures. It has never been run on a person moving.** The real model has been run only on still photos in desktop Chromium: it found the person in 5 of 5, none in a blank frame, at roughly 40–70 ms per frame after a 1.6 s first frame. Leg visibility in a cropped photo fell below the exercise thresholds, as expected. Before relying on it, test on at least an Android phone (Chrome) and an iPhone (Safari, over HTTPS): permission allow/deny, front/rear switch, mirroring and skeleton alignment, portrait/landscape, fullscreen, voice, frame rate and battery; for each exercise compare counts with a human count over several body types, clothing, lighting and camera distances. Phones need HTTPS (`localhost` is the only plain-HTTP exception).

Expect errors with loose clothing, poor light, other people in frame, occluded limbs, or an angle between side and front. Inference runs on the main thread: median 32 ms, 95th percentile 43 ms per synthetic frame on the development PC, so the loop settles near 15 fps. Moving it to a Web Worker would free the main thread but needs per-frame bitmap transfer and a classic-worker build for MediaPipe's loader, with the current path kept as fallback. Not done, because it can't be verified without a real camera.

## AI coach

**No external AI provider is connected.** CI exercised the Coach Edge Function on local Supabase with a provider stub. The app works fully offline.

### Backend

```
Coach screen → ai.ts (safety, offline rules) → aiGateway.ts → Edge Function `coach` → provider adapter
```

| File (in `supabase/functions/`) | Role |
| --- | --- |
| `_shared/protocol.ts` | Request/response/action schema and validation; shared with the browser |
| `_shared/safety.ts` | Fixed safety replies and output filter; shared with the browser |
| `_shared/gateway.ts` | Auth, size and schema checks, consent, rate limits, quotas, timeout, retries |
| `_shared/anthropic.ts` | Anthropic adapter (structured JSON output) |
| `coach/index.ts` | Deno entry point; wires Supabase and the adapter |

Request order: authenticate → validate → consent → safety screen → reserve quota → call provider → validate and filter the answer. Safety topics never reach the model.

Only temporary failures (network, 408, 429, 5xx) are retried, on the configured model. A refusal is returned as one: never retried, reworded or sent to another model or provider. There is no fallback model. Output tokens are held while a request is in flight so parallel requests can't overshoot a budget. The offline rules answer whatever they can, so the AI only gets open questions. Any failure shows the offline answer with the reason.

Stop ends loading and calls the authenticated `ai_cancel_own_request` RPC independently of the busy `coach` function. The function polls the owner’s cancellation flag and aborts the provider request. The deadline still limits the call if the cancellation signal fails.

### Environment variables (server only)

Set with `supabase secrets set`. Never prefix them with `VITE_` or put them in `.env.local`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `AI_ENABLED` | off | Must be `true` |
| `AI_PROVIDER` | – | `anthropic` |
| `AI_API_KEY` | – | Provider key |
| `AI_MODEL` | – | Model id |
| `ALLOWED_ORIGIN` | `http://localhost:5173` | App URL for CORS |
| `AI_PER_MINUTE` / `AI_PER_DAY` | 5 / 30 | Requests per user |
| `AI_MONTHLY_TOKENS_PER_USER` / `_TOTAL` | 200000 / 2000000 | Cost caps |
| `AI_MAX_OUTPUT_TOKENS` | 4000 | Per request |
| `AI_TIMEOUT_MS` / `AI_RETRIES` | 30000 / 1 | |

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are supplied by Supabase to the function.

### Deployment requirements

1. Apply all migrations.
2. Choose a provider and model, review its data-processing and retention terms, and set a spending limit in its console.
3. `supabase secrets set ...`, then `supabase functions deploy coach`. Verify that the owner RPC cancels the provider request before the deadline on the hosted stack.
4. Schedule `select public.ai_purge_expired();` daily (pg_cron).
5. Sign in, allow the AI under Coach → Privacy, and test with real requests, including safety and injection prompts, before offering it to anyone.

To add a provider, implement `Provider` and add it to `providers` in `coach/index.ts`.

### Actions

The model can only name an action; `coachActions.ts` builds the change with the training and nutrition engines, shows a preview, and writes only after the user confirms. Previews are rebuilt at confirmation time and expire the next day. Decisions are recorded. Types: new workout, easier/no-equipment, swap exercise, reschedule, shorten, recovery session, meal alternative, shopping list, food log, weekly report, progress explanation, remember.

### Security and privacy controls

- Provider key exists only on the server.
- External processing needs consent (versioned, stored append-only, checked server side on every request).
- Context excludes name, email, height, body weight, sex, free-text notes, medical conditions, custom food names, camera data and demo records. Personalisation off sends only age band, experience, limitations, equipment, diet and allergies. Users can view the exact context.
- Email addresses and phone numbers are removed from the question and history. Earlier messages about pain, eating concerns or other safety topics are never sent. Other text is sent as typed.
- Model output must match the schema exactly; unsafe text is discarded. Nothing from a model is executed.
- Usage counters and limit functions cannot be written by users. Nothing logs question or answer text.
- Retention: 20 conversations, 60 messages each, 180 days.

Weekly reports (`engine/report.ts`, shown under Progress → Insights) are calculated entirely in the app from non-demo records.

## Database

| Migration | Purpose |
| --- | --- |
| `20261211000001_schema.sql` | Core tables |
| `20261211000002_rls.sql` | Row level security |
| `20261211000003_seed_exercises.sql` | Original 30 exercises |
| `20261211000004_training_engine.sql` | New goals, check-in fields, weekly plans, `training_adjustments`, exercise metadata, 11 new exercises |
| `20261211000005_nutrition.sql` | `nutrition_settings`, `meal_plans`, `custom_foods`, limitation fields, Jain diet, fibre, 16 new exercises |
| `20261211000006_live_trainer.sql` | Jumping jack and sit-up |
| `20261211000007_ai_coach.sql` | Coaching preferences and memory, conversations, messages, recommendation history, weekly reports, consent records, usage counters, limit and retention functions |
| `20261211000008_reliability.sql` | `updated_at` and indexes on synced tables, `sync_deletions`, `sync_cursor` and `sync_apply` functions, AI token holds. Adds only; existing data is kept |
| `20261211000009_user_records.sql` | `user_records` (templates, custom exercises, scheduled workouts, measurements, goals, soreness, challenge picks); lets logged sets reference custom exercises |
| `20261211000010_set_grouping.sql` | `exercise_sets.linked`, so history keeps supersets and circuits. Apply it before syncing with this version: set uploads fail without the column |
| `20261211000011_ai_request_cancel.sql` | Tracks Coach cancellation requests by request ID |
| `20261211000012_ai_cancel_own_request.sql` | Adds the authenticated owner’s Stop RPC and coordinates registration and cancellation per owner |

Apply all 12 migrations in order. CI verified them on a clean local Supabase database. Hosted deployment is pending.

Synced: profile and preferences, logs, workouts and feedback, check-ins (`recovery_logs`), weekly plans (`workout_plans`), recommendations and their history (`training_adjustments`), coach conversations, memory, decisions and saved reports. Written from the app but not read back: `personal_records`, `achievements`, `daily_activity_summaries`.

### Sync

`services/sync/engine.ts` does a three-way merge between the device, the last agreed copy and the server.

- **Incremental:** after the first sync only rows changed since the cursor, and deletion records, are downloaded (in pages of 1000). A device away over 80 days downloads everything.
- **Atomic and idempotent:** writes go through `sync_apply` in one transaction (batches of 2000), so retries are safe.
- **Conflicts:** a record changed on both sides is not overwritten. Profile → Account shows both and asks. A workout's sets and a conversation's messages stay with their parent. If the server changes mid-sync, nothing is written and the next sync re-reads.

## Training tools (Phase 8)

| Feature | Screen | Logic |
| --- | --- | --- |
| Workout builder, supersets, circuits, timed sets, custom exercises | `/builder` | `engine/workouts.ts` |
| Month and week calendar | `/calendar` | `engine/calendar.ts` |
| Muscle map | `/muscles` | `data/muscles.ts`, `engine/strength.ts` |
| Strength and volume analytics | `/analytics` | `engine/strength.ts` |
| Measurements, goals, private photos | `/body` | `engine/measurements.ts`, `services/photos.ts` |
| XP, badges, weekly challenges | `/rewards` | `engine/gamify.ts` |

- Dates are local `YYYY-MM-DD` strings; weeks start on Monday.
- Templates run as ordinary sessions with `planId` `tpl:<id>`, so history and progression treat them like any workout.
- New record types sync through one table, `user_records` (one row per record, `kind` + JSON), so they share the existing cursor, tombstones and conflict screen.
- Estimated one-rep max uses Epley (1985), `weight × (1 + reps / 30)`, for 1–10 reps only. Muscle volume counts assisting sets as half. Nothing estimates recovery.
- XP is recalculated from records and never stored, so it can't be awarded twice. Training beyond 5 days a week earns nothing; weeks with rest earn a bonus.
- Custom exercises carry optional `limits` (areas loaded, equipment, level, impact). `isAllowed` in `constraints.ts` rejects any without them; use it wherever an exercise is suggested.
- Grouped exercises are marked `linked` (done with the one above). Remove exercises with `keepGroups`, so a group never attaches to the wrong neighbour.
- Photos live in IndexedDB per account, need consent, are re-encoded to drop metadata, and are never synced, exported or analysed. Account deletion, "remove local copy" and "Delete all data" remove them.
- `components/MuscleMap.tsx` exports `AnatomyViewProps`; a 3D viewer can implement the same props.

## Exercise media

`EXERCISE_MEDIA_MANIFEST.json` describes all 59 built-in exercises, under the same IDs the app and database use (don't rename them). No videos exist yet, so every exercise shows "No demonstration video yet. Follow the written steps." Files go in `public/media/exercises/<id>/` (see the README there).

- `npm run media` scans and validates files, rewrites the manifest and `src/data/mediaIndex.json`.
- `npm run media -- import <id> <front|side|thumbnail> <file> --source ai_generated --license "..."` adds one.
- A video is only shown once it has a source and a licence. Pose descriptions are in `scripts/media-poses.json`.
- Rows in the Supabase `exercise_media` table take precedence over local files.

## Account and privacy

Profile → Privacy: export everything as JSON, delete chosen history (all or older than a date), withdraw AI consent, delete conversations or memory, replace the local cache, log out other devices or everywhere, delete the account.

Account deletion calls the `account` Edge Function, which needs a valid session and the password, deletes only the caller, and relies on `on delete cascade` for every table. Deploy it with `supabase functions deploy account`. Tested against mocks only. Already-issued access tokens stay valid until they expire after "log out everywhere".

## Offline, recovery and reminders

- **PWA:** installable; the service worker caches build files (and the camera model after first use), never anything cross-origin or sent with credentials. A new version waits until the user taps Update.
- **Unfinished workouts** are saved on every change, per account, with the rest timer. A banner offers Resume or Discard. A workout finished after 3+ idle hours keeps its original date and length. Finishing twice, including from another tab, saves one record.
- **Reminders** (`engine/reminders.ts`) are off by default, stored per device, and **only work while the app is open**. There is no push server.

## Performance

| Measure | Before | After |
| --- | --- | --- |
| Initial JavaScript | 945 kB (291 kB gzip) | 847 kB (263 kB gzip) |
| Idle re-renders from the rest timer | 4 per second | none |
| Session screen re-rendered by its clock | whole page, each second | the clock only |
| Workout and weigh-in history rows | all | 20, then more on request |

Since Phase 8, React, Supabase and the animation library are separate chunks, which clears Vite's 500 kB warning. The startup download is about the same size, but app updates no longer re-download the libraries. New screens load only when opened.

## Data quality

`tests/data-quality.test.ts` checks duplicates, impossible values, calories against macros, portion weights, allergens implied by ingredients and diet class. It checks consistency only: **nutrient values remain unverified**, and the app labels them so.

## Earlier local verification (11 December 2026)

| Check | Result |
| --- | --- |
| `npm test` | 322 passed, 0 failed, 21 files |
| `npx tsc --noEmit` | passed |
| `npm run build` | passed |
| `npm run media` | 59 exercises, 0 with playable video, 59 missing at least one file, no problems |

- **Real SQL, local and disposable** (PGlite, in memory): all eleven migrations, upgrading existing data, row level security, `sync_apply`, and a grouped workout written and read back by a second device (`tests/grouping.test.ts`, `tests/database.test.ts`). `auth` is stubbed; this is not a Supabase server.
- **Mock sync** (in-memory stand-in): two-device merge, conflicts, offline recovery, deletions.
- **Browser:** local production build in desktop Chromium at phone size, guest mode, no backend.

## Real-stack integration check

### Current Coach Stop verification on `work`

[AuraUp integration run #13](https://github.com/hirenmp10/aura-up/actions/runs/49019409307) **passed on attempt 1 in 3m 14s**. CI tested `5d9babbead93139808fa93a63bcb0de293b80ca9` on `verify/coach-stop-5d9babb` using a disposable real Supabase stack, synthetic accounts and a local provider stub. Stage 4 confirmed all 12 migrations on a clean database.

**Stage 10 passed.** The timings below are assertion bounds. Exact measurements were unavailable.

- The authenticated owner’s `ai_cancel_own_request` RPC succeeded. A second account using the same request ID could neither block nor cancel the owner’s request.
- The stub recorded one abort, zero answers and zero expirations for the stopped request. It observed the abort within 3 seconds of Stop and under 10 seconds from receipt. The no-Stop control closed 27–33 seconds after receipt against a 30-second deadline.
- The UI stopped showing the loading indicator and displayed “Stopped.” within 3 seconds. No late reply appeared or was saved. The next message succeeded.

Verification on hosted Supabase and with a live AI provider remains pending.

### Earlier verification

[AuraUp integration run #11](https://github.com/hirenmp10/aura-up/actions/runs/48956066034) **passed on attempt 1** on `main` at `2aea2c01ee5d9d97a722c742359ad61b37d4b857`. Stage 4 confirmed all 11 migrations in the clean database’s migration history.

**Stage 10 — Coach Stop.** Within 3 seconds of pressing Stop, loading ended and “Stopped.” appeared. The local provider stub recorded one aborted request, zero answers and zero expirations. No late reply appeared or was saved. The next message succeeded.

The provider deadline was 6 seconds. The test allowed 20 seconds to observe the disconnect. Without exact timing, run #11 could not distinguish a disconnect immediately after Stop from one at the deadline.

**Earlier CI results (12 December 2026).** Run [#7](https://github.com/hirenmp10/aura-up/actions/runs/48855528504) on commit `425cfd8` passed all ten stages (2m 54s); run [#4](https://github.com/hirenmp10/aura-up/actions/runs/48850038650) first passed the original nine. It could not run on the original development machine (no Docker), so it has only run on GitHub's Linux runner. Runs #1-#3 failed on config and selector mistakes, listed below.

### Workflow and stages

- **Workflow:** `Integration (real Supabase stack)`, file `.github/workflows/integration.yml`. Manual only (`workflow_dispatch`); no secrets, no hosted project, no AI key. Runs on `ubuntu-24.04`, Node 22.12.0.
- **Local command:** `npm run integration` (needs Docker, `npm ci` and `npx playwright install chromium`). `npm run integration:preflight` only checks prerequisites and names what is missing.
- **Pinned:** Supabase CLI 3.6.0 and Playwright 1.66.0 (`package.json`, `package-lock.json`). Action versions are major tags (`@v4`); pin them to commit SHAs if your policy requires it.
- **Files:** `supabase/config.toml` (ports 54420-54426, own project id, email confirmation on, mail rate limit raised), `scripts/integration/run.mjs` (orchestrator), `scripts/integration/lib.mjs` (helpers), `integration/helpers.mjs`, `integration/01-auth-and-sync.itest.mjs`, `integration/02-functions-and-deletion.itest.mjs`, `integration/03-coach-cancellation.itest.mjs`, `vitest.integration.config.ts`. The stand-in tests in `tests/` are a separate suite and still run with `npm test`.

| Stage | What it checks |
| --- | --- |
| 1 prerequisites | Node, pinned CLI, `docker info`, Chromium, free ports. Fails naming the missing piece and the fix |
| 2 start | Removes any old stack of this project, then `supabase start` on a clean database |
| 3 connection | URLs and keys read from `supabase status -o env` at run time; nothing is hard-coded |
| 4 migrations | All 12 migrations applied (versions read from `supabase_migrations.schema_migrations` in the database container), then Auth, REST and the test inbox answer |
| 5 app | Builds the app against this stack into a temporary folder and serves it on 4173 (not 5173) |
| 6 functions | Real `supabase functions serve`, no AI settings. Ready only when both functions return their own 401 |
| 7 journey | Sign up; unverified sign-in refused; open the emailed verification link; onboarding; log out and in; request a reset and open the emailed link; set a new password; old rejected, new accepted (API and UI); grouped workout with a timed set saved; rows read back from the real database (`exercise_sets.linked`); second browser profile shows the same order, grouping and seconds and "Superset A" in history; Coach with no token, bad token and no provider (503 `not_configured`); offline fallback |
| 8 restart | Functions restart with a placeholder provider aimed at a closed local port, so no request can leave the machine |
| 9 functions | Coach without consent (403), with consent (reaches the provider step and fails there with 502), after withdrawal (403), consent not shared between accounts; B cannot read, write or delete A's rows; account function needs token, `DELETE` and the right password and ignores a supplied user id; A deleted completely; B's rows intact and readable; B then removed |
| 10 Coach Stop | Compare the owner RPC’s effect on the held request with a no-Stop deadline control. Check account isolation, UI feedback, late replies and the next message |

- **Diagnosing a failure:** the console and `integration-logs/run.log` name the failed stage and show the last output of that stage. Browser steps add the page address (without query) and the first 500 characters of visible text. `integration-logs/*.log` hold the Supabase, app and function output. Everything is redacted.
- **Secrets:** passwords are random per run and held in memory and in a temporary folder that is deleted afterwards. Passwords, keys, JWTs, `token=`/`code=` link parameters and email links are redacted from every log line and from the summary (unit-tested in `tests/integration-lib.test.ts`). The workflow uploads only the redacted logs and `summary.md`: no traces, videos or screenshots. Email links are only ever passed to the browser.
- **Cleanup:** the orchestrator always stops its child processes, runs `supabase stop --no-backup` for its project id and deletes its temporary folder; the workflow repeats the stop in an `always()` step.
- **Earlier timing measurements.** The stub observed a disconnect 29,992 ms after Stop in run #6 (30-second deadline) and 5,991 ms after Stop in run #7 (6-second deadline).
- **Earlier cancellation path (migration 11).** The browser sent Stop to the same `coach` function that was waiting for the provider. Runs [#8](https://github.com/hirenmp10/aura-up/actions/runs/48857410346), [#9](https://github.com/hirenmp10/aura-up/actions/runs/48858260003) and [#10](https://github.com/hirenmp10/aura-up/actions/runs/48859790676) showed that on the local Supabase stack (`supabase functions serve`, CLI 3.6.0, edge runtime 1.81.0, `policy = "oneshot"`) the `coach` function handled **one request at a time**. While the stub held one request, every other request to `coach` waited until the held call ended at the 30 s deadline, whichever account, session or method it used (run #10: GETs from the holder's two sessions and from another account, and cancels from the holder and from another account, all timed out at 8 s while the stub still held the request; the provider connection then closed at 29,998 ms and 29,999 ms, the deadline, and the held request returned 504). The cancel request queued behind the call it was meant to cancel. The repository retains `04-hold-diagnostics.itest.mjs` separately from the workflow. Migration 12 lets Stop bypass that queue.

**Earlier checks on the original development machine (no Docker)**

| Check | Result |
| --- | --- |
| `npm test` | 322 passed, 0 failed, 21 files (11 new tests for the helpers and configuration) |
| `npx tsc --noEmit`, `npm run build`, `npm run media` | passed; 59 exercises, 0 with video |
| Syntax check of the orchestrator and both suites; workflow file parsed as YAML | passed |
| `npm run integration:preflight` | failed as designed, naming: CLI not installed, no Docker, no Chromium |
| `npm run integration` (real stack) | not run locally (no Docker); **passed in GitHub Actions, run #4** |

**CI run history for `hirenmp10/aura-up`**

| Run | Commit | First failing stage | Cause and fix |
| --- | --- | --- | --- |
| [#1](https://github.com/hirenmp10/aura-up/actions/runs/48847557501) | `a5257da` | 2 start clean Supabase stack | `[inbucket]` in `supabase/config.toml` is rejected by CLI 3.6.0; renamed to `[local_smtp]` (`264f28c`) |
| [#2](https://github.com/hirenmp10/aura-up/actions/runs/48848091808) | `264f28c` | 4 migrations | Stack started and all ten migrations ran, but the check parsed `migration list` output wrongly; it now reads the history table from the database |
| [#3](https://github.com/hirenmp10/aura-up/actions/runs/48848681274) | `afc5082` | 7 real Auth, sync, Coach | Stages 1-6 passed (stack, ten migrations, app build, real functions). Real sign-up, unverified-sign-in refusal and the emailed verification link all passed. The "signs in after logging out" step failed because my greeting selector also matched the exercise "Bodyweight Good Morning"; selector anchored |
| [#5](https://github.com/hirenmp10/aura-up/actions/runs/48851964089) | `bbbbc71` | 10 Coach Stop | New stage: the stub received the request, but its connection did not close within 20 s of Stop |
| [#6](https://github.com/hirenmp10/aura-up/actions/runs/48854514757) | `4868b9f` | 10 Coach Stop | Diagnostic: UI left loading in 47 ms, provider connection closed 29,992 ms after Stop (the function's 30 s deadline), so the disconnect never reaches the function |
| [#7](https://github.com/hirenmp10/aura-up/actions/runs/48855528504) | `425cfd8` | none: **passed** | Stage 10 reworked to assert the guaranteed behaviour with a 6 s function deadline: all ten stages passed, 4 of 4 stage-10 tests, no JWT, key, link-token or bearer values in the log |
| [#8](https://github.com/hirenmp10/aura-up/actions/runs/48857410346) | `983c6a6` | 10 Coach Stop | First try of the explicit cancel route: another account's call to `coach` returned a platform 500 while a request was held |
| [#9](https://github.com/hirenmp10/aura-up/actions/runs/48858260003) | `d054ae4` | 10 Coach Stop | Sequential probes: the holder's calls failed after waiting about 30 s, another account's call succeeded only after the hold had ended |
| [#10](https://github.com/hirenmp10/aura-up/actions/runs/48859790676) | `2b8eee7` | 11 Coach Stop (and a diagnostic stage 10 that passed) | Concurrent probes from three sessions: all blocked until the deadline; held request ended with 504 at about 30.3 s; Stop did not reach the provider before the deadline. Stage 11 then failed as expected |
| [#4](https://github.com/hirenmp10/aura-up/actions/runs/48850038650) | `81940e6` | none: **passed** | All nine stages passed: 13 browser and API steps in stage 7 and the consent, isolation and account-deletion steps in stage 9. The run log was checked for JWTs, key strings, link tokens and bearer values: none |
| [#11](https://github.com/hirenmp10/aura-up/actions/runs/48956066034) | `2aea2c0` | None (passed) | Attempt 1 passed all ten stages. See the earlier Stage 10 observations for run #11. |
| #12 | `dcf5676` | 2 start clean Supabase stack | The inbox could not bind host port 54424. Stages 3–10 were skipped. |
| [#13](https://github.com/hirenmp10/aura-up/actions/runs/49019409307) | `5d9babb` | None (passed) | Attempt 1 verified all 12 migrations and Coach Stop before the deadline with the local stub. |

**Pending live checks** include hosted Supabase, cancellation and answers with a live AI provider, and delivery to real email addresses. GitHub warns that the workflow actions target the deprecated Node 20 runtime. Review the `actions/*` versions before upgrading.

**Manual CI run:** in GitHub, Actions → "Integration (real Supabase stack)" → Run workflow. If it fails, read the "Integration check" step summary for the failed stage, then the `integration-logs` artifact.

## Integration pass (11 December 2026)

**Local Supabase runtime: not run.** Blocker: no Docker or Podman, WSL not installed, no Supabase CLI, no Deno. To set it up on this machine (PowerShell as administrator, restart after the first command):

```powershell
wsl --install
```

```powershell
winget install -e --id Docker.DockerDesktop
```

Then, with Docker Desktop running, from the project folder (`init` once; change the ports in `supabase/config.toml` if they are taken; `start` applies the migrations):

```powershell
npx supabase init
```

```powershell
npx supabase start
```

```powershell
npx supabase functions serve
```

Point a separate build at it with `VITE_SUPABASE_URL` and the anon key that `start` prints. The local test inbox URL is printed too.

**What was used instead:** a throwaway stand-in (not in the repository): the ten migrations in order in PGlite with real row level security and `sync_apply`, the real `coach` and `account` handlers under Node, a stubbed auth API and a mock AI provider. The app was a separate production build, driven in the browser as two origins with separate storage.

| Checked through the UI against the stand-in | Result |
| --- | --- |
| Sign-up form, validation, "check your email", forgot-password message, expired reset link, wrong password, sign-in | Screens pass. Email delivery, verification links and password reset were not tested |
| Superset and timed set saved on one device, opened on a second | Order, grouping and seconds match |
| Same saved workout edited offline and online, resolved, both reloaded | Converged |
| Account B reading, deleting or writing account A's rows | Blocked by row level security |
| Delete account A: wrong password, then right one | A's rows, local copy and photo removed; B unaffected |
| Coach: no token, bad token, consent granted and withdrawn, provider missing, Stop | 401, 401, answer, 403, offline fallback, provider call aborted |
| Substitution with a knee restriction; photo wording on log out, account deletion, reset | Pass |

**Fixed:** the sync conflict screen showed both versions of a saved workout, custom exercise and other `user_records` entries as the same internal ID. It now names the record and shows its contents.

## Still needs live verification

**Supabase** (throwaway project)
- [ ] Apply all 12 migrations and confirm `exercise_sets.linked` exists
- [ ] Sign-up, email confirmation, password reset
- [ ] Two devices: sync a superset, a custom exercise with its details, and a conflict
- [ ] Row level security with two real accounts
- [ ] Deploy `account` under Deno; delete a throwaway account
- [ ] Scheduled `ai_purge_expired`

**AI provider**
- [ ] Deploy `coach` under Deno with a key and spending limit
- [ ] Real answers, refusals, timeouts, quotas and cancel
- [ ] Safety and prompt-injection questions; confirm it never suggests an exercise the limits exclude
- [ ] Consent and withdrawal checked server side

**Physical devices** (Android Chrome and iPhone Safari, over HTTPS)
- [ ] Install, offline launch, update prompt, notifications
- [ ] Camera permission and counting accuracy with real people
- [ ] Adding a photo from the phone camera or gallery (including HEIC), storage limits, deletion
- [ ] Builder, calendar date picker and timed-set timer with touch; timer with the screen locked

## Deployment checklist

1. `npm run fetch-model`, `npm test`, `npm run build`.
2. Create the Supabase project and apply all 12 migrations (back up first if it holds data).
3. Set `ALLOWED_ORIGIN`; deploy the `account` function, and `coach` only if using AI.
4. Schedule `select public.ai_purge_expired();` daily (trims old messages, usage and deletion records).
5. Host `dist/` over HTTPS, serving `index.html` for unknown paths and `sw.js` without long caching.
6. Test with a throwaway account: sign-up, sync between two devices, a conflict, export, account deletion.
7. On a real phone: install, offline launch, update prompt, notifications, camera.

## Supabase setup

1. Create a new project used only for this app.
2. Run the 12 migrations in order (SQL editor, or `supabase db push`).
3. Copy `.env.example` to `.env.local`; set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (never the service-role key).
4. In Auth settings add your app URL to the redirect URLs.
5. Restart `npm run dev`.

## Pending integrations

- **Hosted Supabase.** CI verified a disposable local stack. Hosted deployment and real email delivery remain untested.
- **Edge Functions.** CI ran `coach` and `account` through `supabase functions serve`. Hosted execution remains unverified.
- **Background push notifications.** Would need a push service and server scheduling.
- **Exercise videos.** Add rows to `exercise_media` (https URL, source, verification status) from trusted server code. The player picks them up; rejected rows are hidden. No videos exist today.
- **External AI.** Built but not connected; see AI coach → Deployment requirements. The older `ai_training_plans` and `ai_recommendations` tables are unused.

## Known limitations

- Training thresholds are sensible defaults, not clinically validated. The app gives no medical advice.
- The limitations note is read by simple English rules; the explicit selections are what to rely on.
- Food values and prices are unverified approximations. Allergen data cannot account for brands or cross-contamination.
- Meals come from a fixed set of about 60 combinations, so strict restrictions leave little variety.
- The shopping list converts cooked portions to raw ingredients with rough ratios.
- Weekly budget is applied as one seventh per day.
- The Jain flag is a general guide; practices vary.
- Exercises rotate across the week, so an accepted load change applies when that exercise next appears.
- Warm-ups and cooldowns are short generic routines.
- Without equipment, pulling exercises are light (floor raises), not a substitute for loaded rows.
- An in-progress workout is not synced, and reminder settings stay on each device.
- The conflict screen shows a short summary of each version, not a field-by-field comparison.
- Installation and offline launch have been checked in desktop Chromium only.
- Safety screening is English keyword matching. It can miss phrasing or flag harmless questions; it is not a guarantee, and a connected model must be tested before use.
- Offline, the coach understands a limited set of questions, follow-ups and food names.
- AI answers are not streamed. A live provider may continue processing or bill for tokens after the connection closes. Its behaviour on Stop remains unverified.
- If saving a consent withdrawal to the server fails, the device still stops sending, and the app says so.
- Account deletion does not erase copies already exported or kept on other signed-out devices.
- Custom exercises are checked against limits only once the user fills in their details, which are self-reported. They are offered as substitutes by muscle; the plan generator never picks them.
- The muscle map is simplified artwork, and muscle assignments are general, not individual.
- Progress photos exist on one device only and are not in the data export, so there is no backup.
- Superset links in workouts synced by earlier versions were never uploaded; the device that recorded them still has them locally, and re-uploads them at its next sync.
