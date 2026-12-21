# Sprint 05 architecture notes

These notes cover only what Sprint 05 added or changed. The earlier design is in `docs/AI-COACH-ARCHITECTURE.md` and `docs/ADAPTIVE-TRAINING.md`.

## Principles kept

- **Numbers come from code, not from a model.** Workout edits, calorie targets, streaks, tube suggestions and progress figures are computed by deterministic engine functions. The AI Coach only proposes actions from the fixed `AiAction` union.
- **Nothing changes without consent.** A Coach proposal is a preview. `decide()` rebuilds it from current data, re-checks every edit, and applies it only on accept.
- **Sample data is never evidence.** Every stat, streak, badge, comparison and "last time" line filters out `demo` records.
- **Unknown stays unknown.** Food the parser can't match, exercises without approved video, and ranges without records are all shown as such, never filled in.

## New modules

| Module | Role |
|---|---|
| `src/coach/tone.ts` | `styleReply` rewrites wording for the chosen coaching style. Numbers, safety text and proposals pass through unchanged. |
| `src/services/coachActions.ts` (extended) | `WorkoutEdit` (easier, harder, shorten, swap), `refineWorkout`, `replacementsFor`. `decide(…, edits)` re-validates on accept. `previewKey` ignores edits, so earlier pinned previews still match. |
| `src/engine/modify.ts` (extended) | `makeHarder`: +1 set within a cap for each level, rest −15 s down to 30 s, never more weight. |
| `src/engine/player.ts` | Pure functions for the live session: pause and resume, active time, skip, notes, in-session replacement, previous performance. |
| `src/data/goals.ts` | Eight user-facing goals mapped onto the engine's goal set; primary plus up to two secondary goals. |
| `src/engine/motivation.ts` | Weekly streaks against the user's own target, and the next workout. `gamify.streakTarget` is the single definition. |
| `src/engine/tubes.ts` | Parses tube ids, history per movement and rating, and a cautious next-step suggestion that uses owned tubes only. |
| `src/engine/skills.ts` | Calisthenics ladders with goal, practising, not started and restricted states. |
| `src/engine/ranges.ts` | 7d–all ranges, day/week/month buckets, totals with an honest previous-period comparison. |
| `src/nutrition/parseLog.ts` (extended) | Regional food aliases, measures, grams and ml, and `notes` listing each assumption. |
| `scripts/media-inventory.mjs` | Read-only report built from the catalogue and the media manifest. |

## Data that stays on the device

Sprint 05 added fields that have **no database columns yet**. `fromRows` (`src/services/sync/rows.ts`) carries them over from local state when a sync arrives, so they survive syncs on the same device. They do not reach a second device.

| Field | Where it lives |
|---|---|
| Main and secondary goals | `profile.goals` |
| Training modes and tube colour labels | `profile.training` |
| Coaching style | `coach.tone` |
| Workout notes, skipped exercises, practice data | `WorkoutLog.notes`, `skippedIds`, `practice` |
| Pause state of an active session | `session.pausedAt`, `pausedMs` (the active session is local by design) |

Proposed migration (**not applied**; changing the hosted database needs approval):

- `training_preferences`: `goals jsonb`, `training_modes jsonb`, `coach_tone text`.
- `workout_sessions`: `notes jsonb`, `skipped_exercise_ids text[]`.

Each column needs RLS coverage identical to its table, a `toRows`/`fromRows` round-trip test, and a PGlite migration test like the existing ones.

## Compatibility

- Storage keys remain `fitnessapp:*`, and the persisted state shape only gained optional fields, so existing installs load unchanged.
- A profile without `goals` falls back to its engine goal. `primaryGoal()` also falls back when the stored choice and the engine goal disagree.
- Tube exercise ids already contain the rating (`tube-row-20`), so history and suggestions need no new storage.
