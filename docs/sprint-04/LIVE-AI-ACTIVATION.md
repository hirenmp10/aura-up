# Sprint 04 — Live AI activation (plan and runbook)

Base: `development/ai-coach-latest` @ `220a71a` (Sprints 01–03 merged; integration run #21 10/10 on the PR head). `main` @ `261f238`, unchanged.

**Scope:** connect the existing Coach gateway to a real Anthropic model, prove one real answer, then measure a small live sample before any beta user sees it.
**Not in scope:** new features, new coach behaviour, schema redesign (unless the live check forces it, §7), deployment to anyone but you.

Every step that spends money is marked 💳 and needs your explicit go-ahead in the conversation at that moment. A plan approval is not a go-ahead for spending.

## 1. Gates

| Gate | What happens | Who | Spend |
| --- | --- | --- | --- |
| G0 | Accounts, limits, key, test project ready (§2–§4) | You | Credits purchase only |
| G1 | 💳 **One** request; verify it was genuine (§5) | You, with my guidance | ≈ cents |
| G2 | 💳 Measured live sample: 20 fixed synthetic questions (§6) | Me, after your go-ahead and a stated cap | ≤ $1 at Sonnet 5.5 caps |
| G3 | Beta switch-on with quotas, spend limit and kill switch (§8) | You | Beta usage |

Stop at the first failed gate. Nothing moves to G(n+1) without your approval.

## 2. What only you can set up (G0)

| Item | Where | Notes |
| --- | --- | --- |
| Supabase **test** project | supabase.com → New project | Not a project with real data. Note the project ref, URL and anon/publishable key. |
| Auth | Supabase Dashboard → Authentication | Email sign-in on. Site URL = the app origin (`http://localhost:5173` for dev). |
| Anthropic Console account | console.anthropic.com | Separate from a claude.ai login. |
| Credits | Console → Billing | A small amount is enough. |
| Spend limit | Console → Limits | Monthly limit you're willing to lose, e.g. $5–10. |
| API key | Console → API keys, named e.g. `aura-up-test` | Shown once. Store it only in `supabase\functions\.env` (git-ignored) and in Supabase secrets. Never paste it into chat, a terminal command, `.env.local`, a `VITE_` variable or a commit. |
| Model | Your decision (§9) | Any 5.x model works with the adapter. **Not** `claude-haiku-4-5`: it rejects the `effort` setting the gateway sends. |

## 3. Configuration

Frontend `.env.local` (public values only): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.

Edge Function secrets, in `supabase\functions\.env` (copy from `.env.example`):

| Name | For G1 | After G2 | Notes |
| --- | --- | --- | --- |
| `AI_ENABLED` | `true` | `true` | Anything else keeps the Coach offline (kill switch). |
| `AI_PROVIDER` | `anthropic` | `anthropic` | |
| `AI_MODEL` | your model id | same | |
| `AI_API_KEY` | key | key | Secret. |
| `ALLOWED_ORIGIN` | app origin | app origin | CORS. |
| `AI_PER_DAY` | `5` | `10` for the beta | Per user. |
| `AI_TIMEOUT_MS` | `60000` | `30000`–`60000` | The first request compiles the output schema and can be slow. The compiled schema is cached for 24 h. |
| `AI_RETRIES` | `0` | `1` | With 0, a timed-out attempt is never repeated, so nothing can be billed twice. |
| `AI_MAX_OUTPUT_TOKENS` | `4000` | `4000` | Includes the model's thinking tokens. |
| `AI_MONTHLY_TOKENS_TOTAL` | `200000` | set from G2 measurements | Server-side hard cap. |

Never set `ANTHROPIC_BASE_URL`: it is the CI stub override.

## 4. Deploy to the test project (PowerShell in VS Code)

1. Link the project and push the database migrations:

   ```powershell
   npx.cmd supabase login
   npx.cmd supabase link --project-ref <ref>
   npx.cmd supabase db push
   ```
2. Deploy both Edge Functions:

   ```powershell
   npx.cmd supabase functions deploy coach
   npx.cmd supabase functions deploy account
   ```
3. Load the secrets from the file, so the key never appears on the command line:

   ```powershell
   npx.cmd supabase secrets set --env-file supabase\functions\.env
   ```
4. Run `git status`. `supabase\functions\.env` must **not** be listed.
5. Run `npm.cmd run dev`. Sign up a throwaway synthetic account with no real health data. Open Coach → Privacy and allow the external AI service.

## 5. G1 — first genuine response

1. Before sending, check two things:
   * Console → Usage shows nothing new.
   * The Coach's DEV diagnostics show `gateway configured` and your model id.
2. 💳 Send exactly `I don't have access to the gym today.`
3. **Pass** requires all of these:
   * The footer reads `AI answer · <model id>` and shows no fallback notice.
   * A confirmable `Home · … · today` card appears.
   * Console → Usage shows **one** request for that model in that minute. This is the only proof the answer was real.
4. Confirm the card. Home changes and survives a reload.
5. Send `Remember that I prefer mornings`. It should be answered locally, with no new Console request.
6. Withdraw consent and ask again. It should be answered locally, with no new Console request.
7. Report back with the pass/fail result, the footer text, the latency shown in diagnostics, and the token count from the Console. Don't include message bodies or keys.

## 6. G2 — measured live sample (after your go-ahead and a cap)

* Choose 20 fixed questions from `evaluation/review-100.jsonl`: 4 place, 4 time, 4 tube, 4 progress and 4 multi-turn. Use synthetic profiles. No safety cases: those never reach the model.
* Measure for each answer:
  * schema-valid rate;
  * proposals that pass `propose()`;
  * replies whose numbers contradict the app's draft (the residual risk from the review);
  * refusal count;
  * p50/p95 latency;
  * input and output tokens.
* Turn the measured tokens into a beta cost estimate with `npm run coach:cost` (set `INPUT_PRICE`, `OUTPUT_PRICE`, `INPUT_TOKENS`, `OUTPUT_TOKENS`).
* Pass thresholds:
  * 100 % schema-valid or safely rejected;
  * 0 proposals outside the user's equipment;
  * ≤ 1 reply contradicting a draft number;
  * p95 latency < 20 s.

Building this harness is the only code Sprint 04 is expected to need. It will refuse to run without an explicit spend flag and a cap.

## 7. If G1 or G2 fails

| Symptom (function log category only) | Cause | Next step | Billed |
| --- | --- | --- | --- |
| `provider request failed (400)` | Wrong model id, a parameter that model rejects, or `Schema is too complex for compilation.` | Check the model id. If it is right, I split the schema (e.g. text first, actions in a second smaller schema). This is a contained change with tests. | No |
| `(401)` / `(403)` | Key wrong or revoked | Replace the key in `.env`, then run `secrets set` again. | No |
| `(429)` | Rate limit or no credits | Check Billing and Limits. | No |
| Timeout | First schema compile, or a slow model | Retry once after a minute. | Possibly |
| `invalid_response` | Cut off by `max_tokens`, or the output didn't parse | Lower `effort` is already set. Report the frequency. | Yes |
| Refusal | The model declined | Final by design: local answer shown, no fallback model. | Yes |
| `UnknownIssuer` | TLS inspection on your network | Follow `docs/sprint-03/AI-INTEGRATION-REPORT.md` §4. Never disable verification. | No |

## 8. G3 — friends-only beta switch-on

* Keep the Console spend limit on. Set `AI_PER_DAY` to 10 and set `AI_MONTHLY_TOKENS_TOTAL` from the G2 measurements.
* Kill switch: `npx.cmd supabase secrets set AI_ENABLED=false`, or revoke the key. The Coach falls back to local answers.
* Tell testers three things:
  * the coach is not medical advice;
  * an AI answer is labelled `AI answer · <model>`;
  * they can withdraw consent in Coach → Privacy.
* Check Console → Usage daily for the first week.

## 9. Decisions needed from you before G1

1. **Model.** Prices are per million input/output tokens:
   * `claude-sonnet-5-5` ($2 / $10): balanced, and the `.env.example` default.
   * `claude-haiku-5-5` ($0.10 / $0.50): cheapest.
   * `claude-opus-5-5` ($4 / $20): most capable; it always thinks, so it uses more output tokens.
2. **Budget:** the Console monthly spend limit, and the G2 cap (suggested ≤ $1).
3. **Test project:** confirm the Supabase project is a test project with no real data.
