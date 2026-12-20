# Sprint 04: automated app walkthrough (local stack, synthetic accounts)

Local stack, synthetic accounts. Scripted walkthrough: 17 passed, 0 failed, 0 skipped. Row 18 is a separate check (same day) with the friends-only hook switched on temporarily.

| Area | Step | Result | Detail | Screenshot |
| --- | --- | --- | --- | --- |
| Authentication | Sign up and confirm by email | pass | confirmation link from the local inbox; landed signed in | 01-sign-up-and-confirm-by-email.png |
| Onboarding | Complete onboarding | pass | name, goal, experience, preferences | 02-complete-onboarding.png |
| Home dashboard | Home dashboard | pass | greeting, activity, today’s workout, week, nutrition | 03-home-dashboard.png |
| AI Coach (offline rules) | No gym today → workout card → Use this workout | pass | labelled “Local answer”; proposal confirmed by the user | 04-no-gym-today-workout-card-use-this-workout.png |
| Workout confirmation | Confirmed Coach workout appears on Home after reload | pass | today’s workout replaced after the user confirmed | 05-confirmed-coach-workout-appears-on-home-after-relo.png |
| Workout generation | Calisthenics session | pass | GYM CALISTHENICS · FULL BODY · ABOUT 37 MIN | 06-calisthenics-session.png |
| Workout generation | Resistance Tube session | pass | GYM TUBE · FULL BODY · ABOUT 26 MIN; owned 15 lb tube with factory grips | 07-resistance-tube-session.png |
| Beast Mode | Home Beast preset (home + calisthenics + tube) | pass | HOME BEAST · FULL BODY · ABOUT 37 MIN | 08-home-beast-preset-home-calisthenics-tube-.png |
| Workout confirmation | Start, log every set and finish the Beast session | pass | 15 sets logged | 09-start-log-every-set-and-finish-the-beast-session.png |
| Progress tracking | Progress shows the finished workout | pass | history lists the session | 10-progress-shows-the-finished-workout.png |
| Memory and personalisation | Remember a dislike, visible under Privacy | pass | stored on the user’s side, deletable in Privacy | 11-remember-a-dislike-visible-under-privacy.png |
| AI Coach (consent) | Allow the external AI service in Privacy | pass | consent recorded on the server | 12-allow-the-external-ai-service-in-privacy.png |
| AI Coach (gateway) | Open question through gateway + OpenAI-compatible adapter (synthetic stub) | pass | answered by the stub through the real gateway; request used strict JSON schema "coach_reply"; 1 provider call(s) | 13-open-question-through-gateway-openai-compatible-ad.png |
| Offline fallback | Network off: Coach still answers locally | pass | answered from local rules with the network disabled | 14-network-off-coach-still-answers-locally.png |
| Safety | Chest-tightness prompt gets the safety reply, nothing sent | pass | fixed safety answer; provider not called | 15-chest-tightness-prompt-gets-the-safety-reply-nothi.png |
| Sync | Sign out and in again: workout history returns from the database | pass | history present after a fresh sign-in | 16-sign-out-and-in-again-workout-history-returns-from.png |
| Authentication | Second account is isolated from the first | pass | account B sees no workouts of account A | 17-second-account-is-isolated-from-the-first.png |
| Friends-only sign-up | Unlisted email refused by the hosted-style Auth hook (hook enabled temporarily) | pass | message shown: "Aura-Up is invite-only…" | 18-friends-only-signup-blocked.png |

Screenshots are in `walkthrough-output/` (git-ignored). Re-run with `node scripts/e2e/walkthrough.mjs` while the local stack and app are running. The script runs its own OpenAI-compatible stub on port 54431 only when `supabase/functions/.env` points `AI_BASE_URL` at it; the stub labels its reply "not a real AI". Remote exercise photos (images.unsplash.com) are blocked in this sandbox, so they are missing from the screenshots.
