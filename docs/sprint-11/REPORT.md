# Sprint 11: muscle map, timed workouts, 30-day programmes, meal photos, cooking with what you have

Branch `claude/gallant-faraday-iywysw`, based on `claude/sprint-10-google-auth` at 3fb014c. Nothing was merged or deployed.

## What changed

| Area | Change |
| --- | --- |
| Muscle map | Redrawn with separate heads for each group (three quadriceps heads, six-part abs, two calf heads, trapezius, rear deltoids and so on). Groups that can be seen from a side are drawn on it, so the front now shows the trapezius and calves. |
| Wrong muscles lit | The exercise-to-muscle table was checked for every library exercise and is consistent. The cause was the brightness rule: assisting sets counted half, so push-ups lit the shoulders and triceps nearly as much as the chest. Brightness now follows main-muscle sets only; assisting-only muscles stay dim. |
| Recovery | New Training / Recovery view with an estimated recovery percentage, hours to go and a "Ready to train" list. It uses logged sets and the soreness report. It is labelled as an estimate everywhere. |
| AI Coach link | Each muscle has an "Ask the Coach" link, which opens the Coach with a question about that muscle. |
| Timed / non-timed | The workout page has a Non-timed / Timed switch. Timed mode steps through the workout: a get-ready countdown, each set, then rest. Controls are back, pause, +20 s, skip and Done. Holds and cardio always count down. Rep sets either wait for Done or are timed at 2, 3 or 4 s per rep. There are beeps and spoken cues when sound is on. Finishing a set ticks it in the normal log. |
| 30-day programmes | Fat Burn 30, Abs 30, Arms 30 and Face & Neck 30, each with three levels, gradual progression and regular rest days. Progress is read from saved workouts (`program:<id>:<level>:<day>`), so no new synced data is needed. 27 bodyweight exercises were added, with muscle mappings. The routines and wording are original; nothing was copied from the reference apps. Each programme states plainly what it cannot do (spot fat loss, face slimming). |
| Meal photo | Opens a live camera view with a plate guide drawn over it, or a file picker if the camera isn't available. On the friends' site, with AI consent, the photo model names the foods and estimates grams. Calories always come from the app's food table, and every item can be edited before logging. On the local or guest app the photo stays on the device and foods are added by hand. |
| Cook with what you have | New "Cook" tab on the Nutrition page. Ingredients can be typed or read from a photo. Meals from the recipe list are ranked by how many ingredients are missing (at most 2). Diet and allergy rules are applied strictly, and nutrition comes from the food table. |
| Server | New `/api/vision` route on the Pages Function, Workers AI only (`@cf/meta/llama-4-scout-17b-16e-instruct`). Requirements: a valid session, AI consent, the owner's kill switch on, a well-formed `data:` image of 400 KB or less, and room in the same daily limits as the Coach. The model returns names and grams only, which are checked before use. Nothing about the photo or its contents is logged or stored. It can be turned off with `AI_VISION=false`. |

## Free-tier cost

Llama 4 Scout costs 24,545 Neurons per million input tokens and 77,273 per million output tokens, from the Cloudflare pricing page. That makes one photo, at about 1,500 image and prompt tokens in and up to 400 out, roughly 40–70 Neurons. Each photo counts as one request against the existing `AI_PER_DAY` and `AI_PER_DAY_TOTAL` limits, so the 10,000 Neurons per day free allowance still covers expected use.

## Checks

| Check | Result |
| --- | --- |
| `npx tsc --noEmit -p .` | Clean |
| `npx tsc -p cloudflare` | Clean |
| `npx vitest run` | 893/893. New: `tests/sprint11-features.test.ts`, plus `/api/vision` tests in `tests/cloudflare-gateway.test.ts` |
| `node scripts/cloudflare/runtime-check.mjs` (workerd) | 28/28 |
| `CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/e2e/sprint11.mjs` | 17/17, using a fake camera |
| `scripts/e2e/player.mjs` (regression) | 11/11 |

Not verified: photo recognition against the real Workers AI model. That needs the deployed friends' site, and no deploy was made. Its accuracy is unknown until someone tries it with real meals.

## Known issue, not changed here

On the Live Trainer, the plank camera-angle check can block the hold timer while the screen still says "Holding". This was reported in the Codex rehearsal.
