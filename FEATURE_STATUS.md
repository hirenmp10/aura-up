# Feature status (12 December 2026)

## Implemented

- Onboarding, accounts, guest mode, personalised plans, readiness check-ins, progression
- Nutrition targets, meal plans, food logging, shopping list
- Live Trainer (camera, processed on the device)
- Rule-based offline coach; backend for an external AI model (switched off)
- Sync with conflict handling, export, deletion, installable offline app, in-app reminders
- Workout builder: templates, favourites, supersets, circuits, timed sets, custom exercises, scheduling, repeat
- Month and week calendar
- Front and back muscle map with training heatmap and self-reported soreness
- Strength analytics, including estimated one-rep max
- Body measurements, goals, private on-device photos. The photo screen says before upload that photos stay on this device and are not in the data export; the export, history-deletion, account-deletion, reset and log-out screens say how photos are affected
- XP, levels, badges, weekly challenges, streaks
- Exercise media manifest, import and validation script, video player
- Training limits for your own exercises: optional details (areas loaded, equipment, difficulty, impact). Without them an exercise is marked "Not checked", can still be logged, and is never suggested. With them it can be offered as a substitute (matched by muscle), and the app says which limit it conflicts with. This is not a medical check; the weekly plan generator still uses library exercises only
- Supersets and circuits are kept in completed workout history, on the device and through sync (migration ten), and shown in Progress and the calendar

## Locally tested

Automated tests, plus the real SQL migrations in an in-process Postgres (PGlite): training and nutrition rules, storage, account isolation, offline recovery, row level security, and the Phase 8 calculations.

Checked by hand in a desktop browser at phone size: saving and scheduling a workout, calendar, superset session with a timed set, muscle map front and back, analytics, saving measurements, adding a photo, rewards.

Also checked by hand, on a separate local build with test data and no backend: creating and editing a custom exercise and its limit warnings; building and editing a circuit; scheduling it, moving it and checking both dates; completing it and reopening it in history after a reload; cancelling and confirming deletion of a template, a workout and a photo (the other photos stayed); history still readable after its template was deleted.

Integration pass against a local stand-in (real SQL and function handlers, stubbed auth, mock AI; **not Supabase**): two-device sync of a superset with a timed set, offline conflict and resolution, account isolation, account deletion, coach consent, fallback and cancel, substitution under a knee restriction, photo wording. One defect fixed: unreadable versions on the sync conflict screen. Details in `PROJECT_HANDOVER.md`.

### Current Coach Stop verification on `work`

[AuraUp integration run #13](https://github.com/hirenmp10/aura-up/actions/runs/49019409307) **passed on attempt 1 in 3m 14s**. CI tested `5d9babbead93139808fa93a63bcb0de293b80ca9` on `verify/coach-stop-5d9babb` using a disposable real Supabase stack, synthetic accounts and a local provider stub. Stage 4 confirmed all 12 migrations on a clean database.

**Stage 10 passed.** The timings below are assertion bounds. Exact measurements were unavailable.

- The authenticated owner’s `ai_cancel_own_request` RPC succeeded. A second account using the same request ID could neither block nor cancel the owner’s request.
- The stub recorded one abort, zero answers and zero expirations for the stopped request. It observed the abort within 3 seconds of Stop and under 10 seconds from receipt. The no-Stop control closed 27–33 seconds after receipt against a 30-second deadline.
- The UI stopped showing the loading indicator and displayed “Stopped.” within 3 seconds. No late reply appeared or was saved. The next message succeeded.

Verification on hosted Supabase and with a live AI provider remains pending.

### Earlier verification

Earlier CI result (12 December 2026) — run #7 passed all ten stages at `425cfd8`.

[AuraUp integration run #11](https://github.com/hirenmp10/aura-up/actions/runs/48956066034) **passed on attempt 1** on `main` at `2aea2c01ee5d9d97a722c742359ad61b37d4b857`. Stage 4 confirmed all 11 migrations in the clean database’s migration history.

**Stage 10 — Coach Stop.** Within 3 seconds of pressing Stop, loading ended and “Stopped.” appeared. The local provider stub recorded one aborted request, zero answers and zero expirations. No late reply appeared or was saved. The next message succeeded.

The provider deadline was 6 seconds. The test allowed 20 seconds to observe the disconnect. Without exact timing, run #11 could not distinguish a disconnect immediately after Stop from one at the deadline.

Earlier local checks (11 December 2026): 322 tests in 21 files passed, type check passed, production build passed, media validator reported 59 exercises, 0 with video.

## Mock tested

- Supabase sign-in, sync and account deletion
- Coach and account server functions, AI provider responses
- Camera movement detection (synthetic pose data)

## Awaiting live integration

- Hosted Supabase deployment of all 12 migrations
- Hosted Edge Functions (CI exercised both functions on local Supabase)
- External AI provider
- Exercise videos: none exist yet
- Camera accuracy and installation on a real phone

## Unimplemented

- Background push notifications
- 3D anatomy viewer
- Photo sync or backup
- Streamed AI answers

## Known limitations

See "Known limitations" in `PROJECT_HANDOVER.md`. Most important: training thresholds are not clinically validated, food values are unverified, and the app gives no medical advice.
