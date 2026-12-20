# Engineering review — Sprint 03

**Scope:** take over from Codex, verify its work, review the architecture, make the AI Coach understand and act on everyday requests, and make the AI integration diagnosable. **Base:** `development/ai-coach-latest` @ `f696f5e`. **Work branch:** `claude/sprint-03` (local; not pushed, merged or deployed). `main` and the development branch were not modified.

## 1. Recovery of previous work

All Sprint 01, Sprint 02 and Codex work is present: the branch starts at `f696f5e`, which contains `06dcc54` → `261f238` → `f696f5e`. Codex's numbers were reproduced exactly before any change (TEST-RESULTS, "Baseline"). Nothing was deleted. Three existing assertions were updated for intended behaviour changes, each listed in TEST-RESULTS.

## 2. What Codex delivered, assessed

**Solid and kept as is**
* Gateway (`_shared/gateway.ts`): auth → consent recorded server-side → safety → atomic quota → deadline, cancel and Stop → strict parse → unsafe-answer check. A refusal is final. The design is good.
* The proposal model: a model names an action, `propose()` rebuilds it from app data, `decide()` re-checks staleness, same-day and duplicates. This is the right safety boundary, and Sprint 03 extends it rather than bypassing it.
* Training modes (`engine/modes.ts`, `data/tubes.ts`) with a single tube, nominal ratings, no stacking, grips required and anchors only if rated. Practice and review engines. The adaptive simulation (0 invalid recommendations across 24 users × 10 weeks).
* Integration harness (10 stages, provider stub, log redaction).

**Defects found** (confirmed by probing the brief's own examples on `f696f5e`)

| Request | Behaviour on `f696f5e` |
| --- | --- |
| "I don't have access to the gym today" | returned the unchanged gym plan |
| "Replace the last two exercises" | treated as a review of *yesterday*; the proposal was then rejected |
| "Give me Beast Mode at home", "I only have a 15 lb resistance tube" | canned navigation reply offline |
| "Am I actually improving?", "I have permanently stopped going to the gym" | "I'm a rule-based assistant…" fallback |
| "Make the previous plan three days instead", "I want my first pull-up", "Can you explain why?", "Suggest something based on my previous performance" | canned offline reply |
| "im tired, gimme a shrt 15 min hoem wrkout" | shortened the *gym* session, ignoring home and tired |
| "Remember that I dislike burpees" | saved free text only; burpees still generated |
| any request routed "local" | never reached the AI even with consent |

**Other issues**
* Edge Functions imported `npm:@anthropic-ai/sdk` **unversioned** and supabase-js as `@2`, so a deploy could silently change.
* The `UnknownIssuer` failure was left as "unknown". It is now reproduced and explained (AI-INTEGRATION-REPORT §4).
* The diagnostics panel said "Live vs simulated unknown" and gave no way to tell them apart.
* "today/tonight/tomorrow" memories were stored as permanent.
* Codex's 528-case evaluation scores app plumbing against a scripted mock. It is useful, but it does not measure understanding of new wording, which is why the failures above passed it.
* The pinned Playwright Chromium could not be downloaded in Codex's environment (or this one). The browser path is now configurable.

## 3. Architecture after Sprint 03

```
src/coach/understand.ts   wording → slots (pure, offline, deterministic)
src/coach/planner.ts      slots + app state → reply text from records + typed proposals
src/services/ai.ts        safety → follow-up → planner / Codex insights / rules → optional AI
src/services/coachActions propose() previews, decide() applies: the only write path
supabase/functions/...    gateway + Anthropic adapter (pinned SDK), meta {provider, model, ms}
```

Design decisions:
1. **Deterministic first, AI second.** The planner answers what the app can calculate, so offline users get real answers and the AI never has to produce numbers. With consent, the AI receives `context.request` (what was understood) and `context.draft` (the validated change) and explains it. For analyses the calculated lines stay visible above the model's words.
2. **No new frameworks.** Two small modules, about 450 lines total, using the existing generator, constraints, analytics and modify engines.
3. **Scope is explicit.** Today-only changes (`custom_workout`, `replace_last`) never touch Profile. Lasting changes (`set_modes`, `set_days`, `avoid_exercise`) say so on the card, regenerate the week and keep edited and completed days. Requests about *tomorrow* change nothing today.
4. **Privacy is preserved.** Memory commands and food logs never reach the provider. With personalisation off, no draft built from records is sent. The provider stays optional.
5. **Codex's behaviours win where they overlap**, for example review conversations ("final two" / "yesterday") still go to Codex's review flow. The planner defers when the previous turn was a review.

## 4. Training modes review

| Mode | State | Evidence |
| --- | --- | --- |
| Home | Works. Coach can now switch a day to home ("no gym today") or make it the default ("stopped going to the gym") | `coach-planner.test.ts`, browser flow |
| Gym | Works, unchanged. The `gymDays` split is respected | `modes.test.ts` |
| Calisthenics | Works. Progressions are limited by the library: there are no dead-hang, negative or inverted-row exercises, and `pullup` is *advanced*, so beginners get rows and pulling accessories, never pull-ups. The pull-up goal reply says so and refuses to infer readiness | `coach-planner.test.ts` |
| Resistance Tube 10/15/20/25/30 lb | Works. Per-rating exercise ids, single tube, no stacking, grips or handles required (Coach refuses otherwise). Loads are shown as "· 15 lb", never kg. An unowned rating the user mentions is used for that day only, with a warning | `coach-planner.test.ts`, `modes.test.ts`, tube-key sync test |
| Beast Mode (2+ disciplines, 11 combinations) | Works. "Beast Mode at home" combines Home + Calisthenics + the owned tube when grips are confirmed | `coach-planner.test.ts`, brief examples |

## 5. Security and privacy

No new data leaves the device without consent. The provider key is still server-only: a new test scans `src/`, and the built bundle was grepped. Certificate verification was never disabled. The UnknownIssuer reproduction used the sandbox's approved CA and unauthenticated requests only. `supabase/functions/.env` and `.certs/` are ignored by Git, and `diagnose-coach.ps1` fails if the env file is ever tracked.

## 6. Known limitations

* English-only heuristic understanding. Typo correction is conservative (same first letter, edit distance 1, words of 4 or more letters).
* The held-out set has now been used for fixes. Its honest first-run score was 35/40.
* Real-model behaviour (tone, compliance with "don't contradict the draft") is untested until the authorised live check.
* Integration stages 2–10 cannot run in this sandbox; they pass in GitHub Actions (run #20, `c5f0405`, 10/10). The Edge Runtime certificate procedure for inspecting networks is still unverified.

See REMAINING-WORK.md.
