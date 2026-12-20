# AI integration report — Sprint 03

Branch `claude/sprint-03`, based on `development/ai-coach-latest` at `f696f5e`. No paid request was made, no real key was used and no hosted service was touched. Everything marked **verified** below was run in this sprint; everything marked **not verified** still needs the authorised steps at the end.

## 1. The pipeline

```
question
  → safety screen (local; emergencies, pain, minors, prompt injection)            src/services/ai.ts, _shared/safety.ts
  → follow-up resolution ("why?", "and lunch?")                                    resolveFollowUp
  → understanding: slots from everyday wording                                     src/coach/understand.ts   (new)
       minutes, venue, today/permanent, modes, Beast Mode, tube lb, tired/easier,
       focus, dislikes, days/week, swap-last-N, compare-last-N, "am I improving",
       first pull-up, explain, based-on-history, tomorrow; typo + slang tolerant
  → deterministic plan from app data                                               src/coach/planner.ts      (new)
       text built from recorded workouts (analytics.ts), never from a model
       + typed proposals (custom_workout, replace_last, avoid_exercise, set_modes, set_days, remember)
  → [only with consent + configured gateway, and never for memory/food commands]
       request to Edge Function with context.request + context.draft               buildContext + askCoach
       gateway: auth → consent (server record) → safety → quota → provider → strict validation
       model explains the draft; may add actions, which must pass the same protocol
  → proposals rebuilt from current data and previewed                              coachActions.propose
  → user taps confirm → decide(): stale/same-day/duplicate checks → state update    coachActions.decide
  → persisted (localStorage, optional Supabase sync)
```

Two rules hold throughout:

* **Numbers come from the app.** Sets, loads, volumes, trends and comparisons are calculated in `analytics.ts`/`planner.ts`. The model receives them in `context.draft` and is told not to contradict them. For analyses (compare, improving, explain) the calculated lines are always shown first and the model's words follow after "Coach ·".
* **Nothing changes without confirmation.** A model can only *name* an action. `propose()` builds the actual change with the generator and constraint engine, and `decide()` applies it only on the user's tap and only if the preview still matches current data.

### Offline vs live, as the user sees it

| Situation | Label under the message | DEV diagnostics line |
| --- | --- | --- |
| No consent / no gateway / memory or food command | "Local answer" | `offline rules · app-built plan: <kind>` |
| Safety topic | Local safety reply | `safety rule (nothing sent)` |
| Gateway answered | "AI answer · <model>" | `gateway reply · model <id> · provider <ms> ms` |
| Gateway answered without `meta` (simulated or older function) | "AI answer" | `gateway reply without model metadata (simulated or older gateway)` |
| Provider failed / timed out / invalid | Local answer + "… This is an offline answer." | `provider failure → offline answer (…)` |

The model name is the *configured* model reported by the function (`meta.model`); it shows which model was asked, not proof of billing. The billing proof is the provider console in step 5 of §6.

## 2. Protocol changes (`supabase/functions/_shared/protocol.ts`)

New strictly validated actions; unknown fields reject the whole response, `null` is treated as absent:

| Action | Fields | Effect after confirmation |
| --- | --- | --- |
| `custom_workout` | focus, minutes 10–120, venue?, modes?, pounds? (10/15/20/25/30), easier? | Replaces **today only**; Profile untouched |
| `replace_last` | count 1–3 | Swaps the last N planned exercises via `substitutes()` |
| `avoid_exercise` | exerciseId (must exist) | Adds to `exercisePrefs.avoided`; week regenerated, edits kept |
| `set_modes` | modes (unique subset) | Saves training modes + venue; week regenerated, edits kept |
| `set_days` | days 2–6 | Saves training days, rejected above the safe `maxDays` |

`FOCUSES` gained `arms` and `core` (the generator already supported them). `CONTEXT_KEYS` gained `request` and `draft`. The Anthropic JSON schema (`_shared/anthropic.ts`) mirrors all of this; optional fields are `anyOf [schema, null]` because structured outputs require every property.

## 3. SDK decision

* **Kept the official SDK** (`npm:@anthropic-ai/sdk`) rather than raw `fetch`. Raw HTTP would hit the same certificate problem on the actual API call (see §4), and `supabase-js` would still be loaded from npm, so it fixes nothing and loses typed errors, retries control and request shaping.
* **Pinned exact versions** in both functions: `npm:@anthropic-ai/sdk@1.23.0`, `npm:@supabase/supabase-js@2.120.0` (previously unversioned / `@2`). A moving "latest" can no longer change a deployed function silently.
* **Verified (Deno 2.9.9):** both functions resolve and type-check (`deno check`) with the pins. `scripts/diagnostics/sdk-smoke.ts` runs SDK → adapter → gateway against a local stub with a dummy key: 11/11 checks pass, covering the model, token budget, JSON-schema output config, `context.draft` reaching the model input, null-stripping, `meta`, and rejection of an out-of-range action (`docs/sprint-03/evidence/sdk-smoke.txt`). SDK 1.23.0 sends `anthropic-version: 2026-10-21` and the key in the `authorization` header.
* **Not verified:** that the hosted API accepts this exact schema (integer enums, `anyOf` with null, 20 action variants). Only the authorised live check in §6 can prove that.

## 4. The `UnknownIssuer` failure — root cause, reproduced

Codex's Stage 6 failed with the worker unable to load `npm:@anthropic-ai/sdk`: `invalid peer certificate: UnknownIssuer`.

**Reproduced here and explained** (`docs/sprint-03/evidence/tls-check.txt`):

```
$ deno run scripts/diagnostics/tls-check.ts             # Deno's bundled roots only
OK    npm registry: TLS verified, HTTP 200
FAIL  Anthropic API host: invalid peer certificate: UnknownIssuer
$ DENO_CERT=<approved CA bundle> deno run scripts/diagnostics/tls-check.ts
OK    npm registry: TLS verified, HTTP 200
OK    Anthropic API host: TLS verified, HTTP 404
```

In this sandbox the proxy passes the npm registry through untouched (certificate from Google Trust Services) but re-signs `api.anthropic.com` with its own interception CA. Deno does not trust that CA until it is given it. In Codex's sandbox the registry was evidently intercepted too, so the first `npm:` import failed. `supabase-js` would have failed the same way: the SDK import is simply the first line.

**Conclusion: an environment trust issue, not an application defect.** GitHub Actions integration runs #13–#15 (earlier commits such as `627358d`, same unversioned import) passed, and so did run #20 on this branch (`c5f0405`, all 10 stages, with the pinned imports). The fix is to *add* trust, never to disable verification.

### Certificate trust for the local Supabase Edge Runtime (when behind an inspecting proxy)

Only needed on networks that intercept TLS. A hosted Supabase project, and a normal home network, need nothing.

**Proven path:** run `npm run integration` where TLS is not inspected, such as GitHub Actions (run #20 passed all 10 stages on this branch, commit `c5f0405`) or a home network.

**Verified path inside an inspecting network (Sprint 04, 2026-12-20).** This was tested in a sandbox whose proxy re-signs `registry.npmjs.org`, using Supabase CLI 3.6.0 and edge-runtime v1.81.0. The function failed to boot with `UnknownIssuer` until **both** variables below were set. Each test started with an empty Deno cache:

| Settings in `supabase/functions/.env` | Result |
| --- | --- |
| `DENO_CERT=<bundle>` | still `UnknownIssuer` |
| `SSL_CERT_FILE=<bundle>` | still `UnknownIssuer` |
| `DENO_TLS_CA_STORE=mozilla,system` | still `UnknownIssuer` |
| `DENO_CERT=<bundle>` + `DENO_TLS_CA_STORE=mozilla,system` | still `UnknownIssuer` |
| **`SSL_CERT_FILE=<bundle>` + `DENO_TLS_CA_STORE=system`** | **boots; `GET /functions/v1/coach` → `401 {"error":"unauthorised"}`** |

Steps:
1. Get the network's CA bundle from whoever runs the network. It should include the public roots too. Never use a certificate from an untrusted source.
2. Save it as `supabase/functions/.certs/proxy-ca.pem` (git-ignored).
3. Start `supabase functions serve` once. Then run `docker inspect supabase_edge_runtime_fitnessapp-integration --format "{{range .Mounts}}{{.Source}} -> {{.Destination}}{{println}}{{end}}"`, and use the **Destination** of the `supabase/functions` mount. On Linux it equals the host path. On Windows, read it from that output.
4. Add `SSL_CERT_FILE=<destination>/.certs/proxy-ca.pem` and `DENO_TLS_CA_STORE=system` to `supabase/functions/.env`, then restart `functions serve`.

A normal home network, GitHub Actions and a hosted Supabase project need none of this.

## 5. Readiness for a genuine LLM

| Item | Status |
| --- | --- |
| Key only server-side (`AI_API_KEY` as a Supabase secret), never `VITE_` | Verified: `tests/secrets.test.ts` scans `src/`; `diagnose-coach.ps1` flags privileged `VITE_` variables |
| Consent re-checked server-side, versioned | Existing gateway tests pass |
| Quotas, deadlines, Stop/cancel, retries only on transient errors | Existing gateway tests pass |
| Refusal is final, no fallback model | Unchanged |
| Structured output + strict parse; one bad part rejects the answer | Unit + Deno smoke verified |
| Model explains app-computed drafts rather than inventing numbers | Prompt rules + `request`/`draft` context; unit-tested; **model compliance not verified** |
| Provider/model shown to the user and in diagnostics | Verified (unit + browser) |
| Live call to Anthropic | **Not executed.** No key, no authorisation to spend |

**Was a real LLM executed in Sprint 03? No.** Every "AI answer" in this sprint's tests came from a scripted stand-in.

## 6. Manual live verification (needs your explicit authorisation before step 4)

Prerequisites: an approved **test** Supabase project, a disposable synthetic account, an Anthropic API key with a spending limit set in the Console.

1. Apply migrations to the test project and deploy both functions from this branch (`supabase db push`, `supabase functions deploy coach`, `supabase functions deploy account`).
2. Set secrets privately, typing the key at your own prompt, never into chat:
   `supabase secrets set AI_ENABLED=true AI_PROVIDER=anthropic AI_MODEL=<model id> ALLOWED_ORIGIN=<your app origin>` and then `supabase secrets set AI_API_KEY=…`.
   Keep `AI_PER_DAY` low (e.g. 10) for the first test. Make sure there is **no** `ANTHROPIC_BASE_URL` secret: that is the CI stub override.
3. Build the app with only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, sign in with the synthetic account, open Coach → Privacy and allow the external AI service. DEV diagnostics should show `gateway configured`.
4. **Costs money — only after you approve:** send exactly one request: `I don't have access to the gym today.`
5. Pass criteria:
   * The message footer reads `AI answer · <your model id>` with no fallback notice.
   * The reply explains a home session and a confirmable card appears titled `Home · … · today`.
   * The Anthropic Console shows one request for that model at that minute. This is the only proof the call was real and billed.
   * Confirm the card: today's plan on Home changes and survives a reload.
6. Send `Remember that I prefer mornings`. Expect a local answer and no new Console request.
7. Withdraw consent and ask again. Expect a local answer and no new Console request.

If step 5 returns `invalid_response`, the hosted API rejected or deviated from the schema. Record the function log's error *category* only (no bodies) and simplify the schema for that action.

## 7. Cost notes

Local and planner answers cost nothing. A gateway request sends the question, up to 4 shareable history turns and an 8,000-character context cap; output is capped by `AI_MAX_OUTPUT_TOKENS` (default 4,000) and `effort: low`. Memory commands, food logs and safety topics never reach the provider. Use `npm run coach:cost` with measured tokens and current official prices. No price is assumed in this report.
