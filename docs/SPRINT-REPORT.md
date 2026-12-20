# AuraUp engineering report

## A. Decision

The sprint branch is ready for local review. Hold invitations to an AI-enabled private beta. Local workflows and simulation have useful coverage. The deployed function, billing, real model access, phone keyboards, technique review and the release environment remain unverified. No push, deployment, hosted database change, real-user test, paid call or media publication took place.

Base is sprint/coach-training at 06dcc5465ea568afde296112e60c7880fa436297, tree c40ffea03badeb235ce1e1f02be846f308dd730b. The changes are in the working tree. No new dependencies or schema changes. The production build is a local verification artifact.

## B. Change review

Paths below are relative to the repository. The archive inventory lists every file.

| Problem and cause | Implementation | Evidence and residual risk |
| --- | --- | --- |
| A single topic keyword could intercept a multi-part question | src/services/ai.ts and src/engine/coach.ts screen safety first, preserve simple actions and classify comparison, adaptation and explanation requests before generic keyword rules. Added local comparisons and mode navigation. | tests/coach.test.ts exercises the supplied examples with synthetic providers. English heuristics can still misunderstand novel phrasing. AI quality remains unknown. |
| Planned, missed and completed data could be confused. Context was built even for local answers. | src/services/coachContext.ts and src/pages/Coach.tsx build only on a provider route, omit future or unfinished workout records, respect skipped days and readiness, include limits, modes and practice history, and mark missing protein as unknown. supabase/functions/_shared/anthropic.ts distinguishes fact from inference. | Ten profiles, bounded context, no-consent spy, opt-out, sensitive nutrition and demo tests. No token savings or response latency claim. Free-text redaction cannot guarantee anonymity. |
| Remember that could save a literal pronoun. Older async callbacks could mark a new chat stopped. | src/services/ai.ts resolves short preference references for confirmation and guides deletion. src/pages/Coach.tsx tracks the request owner, discards stale completions and aborts on privacy changes. src/components/coach/PrivacySheet.tsx explains sharing. src/services/aiGateway.ts gives safe error reasons. | Local guest and browser simulation, mock gateway and isolation unit tests. Deleting a preference leaves chat history intact. Account switching mid-request has no live browser proof. |
| Mixed training had no unified equipment or session budget | src/engine/modes.ts, constraints.ts, generator.ts, modify.ts, adaptive.ts, src/store/training.ts and src/services/coachActions.ts share mode, equipment, rating and date-aware venue limits with generation, swaps and checked proposals. Duration guard applies even to early exercises. | 1,395 mode profiles and 504 standard profiles. Caps and equipment checks are software rules. They do not establish prescription quality or guarantee every selected discipline appears. |
| No saved mode chooser or temporary preview | src/components/ProfileFields.tsx, ModePicker.tsx, ModeSession.tsx, training/TodayCard.tsx, training/SessionPreview.tsx, src/pages/Home.tsx and Workouts.tsx connect onboarding, profile, daily planning and temporary sessions. Empty changes do not replace today's workout. | Guest onboarding and temporary mode workout, no demo, reload and unchanged saved preference. A temporary session is for today only. The normal weekly plan still uses profile preferences. |
| A tube label could be confused with constant kg | src/data/tubes.ts defines ten written movements at five nominal pound ratings. The rating belongs to the exercise key. src/data/exercises.ts, exercise browser/detail, session, builder, Live and template code distinguish variable resistance. Incline push-ups require a stable exercise bench in the catalogue, scripts/media-poses.json and EXERCISE_MEDIA_MANIFEST.json. | No-anchor, missing handles, fixed/door anchor, subset, zero kg, substitution and history tests. No stacking, even on stackable kits. No generated footage. All new instructions need qualified review. |
| Unfinished work could count towards muscle frequency, future logs towards consistency | src/engine/analytics.ts and report.ts exclude these cases. practice.ts, src/components/Practice.tsx and src/pages/Progress.tsx show per-variation sets, totals, best sets, date, workout difficulty and a push-up progression path. | tests/modes.test.ts and tests/progress-boundaries.test.ts exercise unfinished work, duplicate IDs in practice history, edits, deletions, holds, same-day sessions, DST and adjacent windows. Other dashboards still depend on clean source records. |

### How to try the modes

In Preferences, confirm equipment at the location where it will actually be used. Choose Home, Gym, Calisthenics, Resistance Tube or combine modes for Beast Mode. With Home and Gym, choose gym weekdays. Other days are home. Use the editable Hybrid Strength, Home Beast, Body Control, Tube Power or Complete Hybrid preset, or select a custom subset. Review the generated week. In Workouts → Build a session change the selection, focus, kit and time for a single session. Inspect each exercise before starting. Log completed sets and review Progress → Insights. The library filters by discipline and muscle and searches names, levels and equipment.

Tube-only setup requires owned ratings and compatible grips or handles for most movements. Presses and anti-rotation work require rated anchoring. Hip extension requires a low fixed anchor, strap and parallel rails. No grip or anchor is inferred from a flat band. Unsupported combinations can produce a limitation message and no session. No resisted mobility or cardio prescriptions are implied. A bodyweight-only goal excludes resisted work.

### Compatibility and remaining scope

- Existing profiles without training preferences keep their standard mode and prior signature shape. Legacy exercises retain IDs. Migration 9 already accepts formatted exercise keys for sets. Tests round-trip old and tube history through the row mapping. Settings are scoped to the local owner. Plan content and signatures can sync, including selected equipment. There is no dedicated cross-device mode preference sync. Avoid alternating app versions or devices until tested. An old client may not recognize new tube IDs. Back up before testing.
- Existing generic saved plans, manual exercise logging and camera support are separate from automatic recommendations. No new pose models or video approvals. The media validator covers 59 seeded exercises, zero playable videos. The 50 local tube variants have written guidance only and are outside the seeded media manifest.
- Home/Gym share the profile equipment pool with venue exclusions. Users must confirm common portable gear, or override it for a temporary session. Certain accessory choices are inventory only. Gymnastics skills, skill quality self-ratings, assistance levels, progression gates, tube range of motion and exact anchor history, distribution charts, per-mode coaching and dedicated visual themes remain partial or absent. The app makes no mastery determination. New exercise metadata is a software draft, pending professional review.
- No automatic tube stacking or resistance escalation. Repetitions and time can progress under existing feedback rules. Per-rating records do not establish equivalent tension across brands or setups. Some focus selections may be empty with limited kit. Weekly planning is not a rehabilitation or clinical tool.
- No new AI action can silently switch a saved mode. Suggestions use existing checked action types and the current saved configuration. Free-form provider text cannot be guaranteed safe. Test mixed requests, action applicability, personalization and provider wording before release.

## C. Test evidence

See the results table below and the runnable tests in the archive. Counts of scenarios inside a test are not added to Vitest totals. No browser benchmark was taken before the sprint.

| Category | Baseline | Final | Failed or blocked |
| --- | --- | --- | --- |
| npm test | 382 passed in 23 files | 397 passed in 25 files | 0 failed |
| TypeScript and production build | Passed together | Standalone tsc --noEmit and npm run build passed | None |
| Focused checks | No separate baseline | Coach, engine, modes, limits, training store passed. New York mode and date run 9 passed. Kolkata date run 2 passed | Counts overlap the full suite |
| Plan matrices | No new matrices | 504 standard + 1,395 mode configurations | No failed assertions |
| Chromium guest and simulated | No baseline | Both scripts passed | Real phones, historical set editing and account switch during a request unverified |
| Media rescan | No baseline | 59 seeded exercises validated | 0 playable videos |
| Stock integration preflight | No baseline | Blocked at Stage 1 | Pinned Chromium missing and Supabase CLI version check parsed update notice as part of version |
| Disposable local integration copy | No baseline | Stages 1–5 passed, 13 migrations confirmed | Stage 6 failed. Stages 7–10 skipped |
| Patch | N/A | Whitespace check, clean apply, byte comparison, reverse check and ZIP integrity passed | None |
| Windows diagnostic and live service | N/A | Unverified | No PowerShell installed. No hosted or paid requests authorized |

Test environment used Node 24.22.3 and npm 11.19.1. In tests/modes.test.ts the mode matrix crosses all 15 non-empty selections (four single modes and 11 combinations), all 31 inventories and three experience levels. It varies time, equipment, age-independent restrictions and goals with the rows. It is not a full product of all possible user attributes. The 504 standard cases vary seven goals, three experience levels, four time budgets, three equipment lists and two venues. They check the first training session of each generated week. The mode matrix checks every generated training day. Empty incompatible setups are handled separately. Coach routing tests verify zero provider calls and lazy context builds on the tested local/safety/no-consent paths.

### Local integration limits

No integration or CI scripts were changed in the patch. A scratch copy used the installed Chromium executable setting and parsed the first CLI version line. Auth's internal Docker wget probe went through a proxy and returned HTTP 403. The direct container loopback probe succeeded and the local Auth gateway health URL returned HTTP 200. The diagnostic copy used the CLI startup health override with the suite's independent checks of Auth, REST and inbox retained. This is not a normal successful stock startup. Stage 4 confirmed all 13 migrations and Stage 5 built the app. The copy predates final routing and display refinements.

Stage 6 timed out after 180 seconds with “coach: 503”. The Edge worker logged “Failed loading https://registry.npmjs.org/@anthropic-ai%2fsdk” and “invalid peer certificate: UnknownIssuer”. This was dependency loading before the worker could serve the expected unauthorized response. It does not diagnose the hosted service, credentials or Anthropic availability. TLS verification remained enabled. Use a trusted development environment with approved registry certificates, a working Docker loopback probe, pinned CLI and Playwright browser for the next run. Run npm run integration:preflight first. Use only a disposable local integration project, since the runner recreates it. No live AI evidence can be inferred from that suite either.

### Browser journey register

System Chromium 156.0.8078.79 on Linux, localhost port 4189. The guest run uses a production guest build. The simulated run intercepts the development gateway module in Playwright. It supplies no Supabase account or real model. Network requests outside the test origin are blocked.

| Requested journey | Evidence |
| --- | --- |
| 1–4 | Guest onboarding, sample history disabled, Calisthenics saved, offline mode, local workout question and open comparison |
| 5–7 | Simulated consent, successful answer and network failure with local fallback and no raw error |
| 8–13 | New chat, return via History, delete conversation, confirm a preference, reload and remove it, request weekly report |
| 14 | Preview a hybrid and start a temporary 15 lb tube session. Finish early with a completed set, inspect practice record and unchanged default |
| 15 | No historical set editor found on Progress. Edits tested as recalculated fixtures only. No browser edit claim |
| 16–19 | Reload, Stop, personalisation off with no history sent, withdrawal during request, no saved late reply. Also test duplicate send, retry, switching and deletion while waiting |
| 20 | Real browser account switching blocked before Stage 7. Existing isolation tests use synthetic owners |

Coach layout checked for page overflow with a 500-character unbroken message at 320, 375, 390, 430, 768 and 1366 pixels. Screenshots include a desktop and mobile hybrid, tube builder and Progress. The first browser harness selected a hidden duplicate name and was corrected to target the visible heading. One development navigation exceeded 8 s under concurrent checks. A separate 30 s navigation timeout allowed the simulated rerun to complete with the same interaction assertions. Full-page captures include the fixed navigation. Real touch, keyboard, assistive technology, slow-device rendering and external image delivery need separate checks.

### Progress and privacy scope

The standard tests cover records, estimated strength trends, weight slope, no-history cases, missed sessions, decisions, isolation and privacy operations. New simulations test two sessions on one day as one training day, correct weekly comparisons across a DST weekend, two adjacent 28-day windows across New Year, invalid practice samples and re-computation. This is not exhaustive validation of corrupted imports, every time zone, concurrent sync or every dashboard. Workout completion still follows the existing date-based convention.

## D. Coach readiness

| Area | Assessment |
| --- | --- |
| Conversation | Routing and multi-turn simulation verified locally. Natural-language quality pending |
| Personalisation | Synthetic contexts and opt-out verified. Inspect a real consented request before release |
| Planning | Generated and checked locally. Technique, restrictions and long-term balance require review |
| Progress | Selected calculations verified. Historical editing, malformed imports and device sync remain limited |
| Memory | Explicit confirmation, reload and deletion checked. No automatic contradiction reconciliation |
| Offline | Local questions, simulated outage, cancellation and retries checked. Full offline install and reconnect testing pending |
| Privacy | Browser opt-out plus mocked and in-process ownership checks. Hosted policies and account switching pending |
| Mobile | Six Chromium widths. Real phones pending |
| Provider | No hosted Supabase or live Anthropic verification. Local Edge worker blocked by certificate validation |

## E–F. Deliverables and next steps

Use AuraUp.patch from the bundle. The source directory mirrors changed paths only. See docs/COACH-AND-BETA.md for reviewed Windows worktree steps, diagnostic usage, credentialed verification, rollback, evaluation prompts and the seven-day beta plan. docs/coach-cost.csv is an editable formula worksheet. Open in a spreadsheet with comma delimiter. Review scripts/diagnose-coach.ps1 before running. The script has not run in Windows PowerShell.
