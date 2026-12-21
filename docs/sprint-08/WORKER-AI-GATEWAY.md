# Independent live AI through a Cloudflare Worker: feasibility report

> Historical setup. For the current private beta use the [Sprint 10 Google sign-in guide](../sprint-10/REPORT.md). Skip Zero Trust onboarding and Access permissions.

Status: **the gateway core is built and tested on this machine only** (see "Built so far"). Nothing is deployed, no Cloudflare resource was created, and no AI provider was called. Turning it on still needs your approval and the Access decision below.

Goal: real AI coaching without a Supabase project. Workout history stays on the phone. Only context the user agrees to share is sent. Provider keys stay on the server. Access is limited to invited beta users, with hard rate and spending limits. The Supabase path stays in the code for later.

## Verdict: feasible, and the existing gateway can be reused

The Coach gateway is already written so that it doesn't depend on Supabase.

- `supabase/functions/_shared/gateway.ts` exports `handle(request, deps)`. All Supabase use sits in the ~90-line `deps` object in `supabase/functions/coach/index.ts`: sign-in check, consent lookup, quota reservation, token accounting, duplicate and cancel handling, and the kill switch.
- These parts run unchanged in a Worker: the request and answer checks (`protocol.ts`), the safety screens (`safety.ts`), the OpenAI-compatible provider (`openai-compatible.ts`) and the address rules (`endpoint.ts`).
- On the client, the network call is in one ~100-line file (`src/services/aiGateway.ts`). The per-category sharing switches (Coach → Privacy) and the consent version already exist.

So the change is a second `deps` implementation, one provider adapter and a second client transport. It is not a rewrite.

## Providers compared

| | **Cloudflare Workers AI** | **Groq** (from a Worker) | **Gemini** (from a Worker) |
|---|---|---|---|
| Free allowance | 10,000 Neurons/day on both Free and Paid plans. On Workers Free, requests **fail once it's used up**; nothing is billed. Paid plan: $0.011 per 1,000 Neurons above it | Free plan at $0 with no card. It answers 429 at its limits. Limits are per organisation and shown in the console | Free tier exists, but its limits are unverified: Google's pages were unreachable from here |
| Rough capacity | Llama 3.3 70B: about 149 Neurons for a 2,500-token question with a 400-token answer, so **~65 requests/day** free. 8B models: ~400/day | Example figures from a third party: gpt-oss-120b at 30 per minute and 1,000 per day. Your account shows the real ones | Unverified |
| Key handling | **No key exists.** The Worker uses an `AI` binding, so there's nothing to leak | API key stored as an encrypted Worker secret | API key stored as a Worker secret |
| Privacy (official) | Zero retention for standard inference; content is not used for training | No retention of inference data by default. Usage metadata is kept; inputs and outputs may be logged briefly for abuse checks. **Zero Data Retention** is a switch under Data Controls | **Unpaid tier: human reviewers may read inputs and outputs, and they're used to improve Google products.** Google says not to send sensitive data. The paid tier excludes this |
| Structured answers | JSON Mode (`response_format` `json_schema`) on Llama 3.3 70B fp8-fast and Llama 3.1 8B. It can fail with "JSON Mode couldn't be met"; no streaming | OpenAI-compatible; Aura-Up's adapter already supports it and has been tested with mocks | OpenAI-compatible endpoint; adapter already supports it |
| Code needed | New ~60-line adapter for the binding, or the existing adapter on Cloudflare's OpenAI-compatible URL | **None.** `AI_PROVIDER=groq` already works | None |
| Account and spend risk | Same Cloudflare account as the website. Workers Free has no overage billing | Separate account, no card | Free tier is unsuitable for health data; paid tier means spending |

Sources: Cloudflare's docs (official sources on GitHub, read 2026-12-21): Workers AI pricing, data usage, JSON Mode and OpenAI compatibility; Workers, Pages Functions and D1 limits and pricing. [Groq: Your Data](https://console.groq.com/docs/your-data), [Groq: Rate Limits](https://console.groq.com/docs/rate-limits), [Gemini API Additional Terms](https://ai.google.dev/gemini-api/terms) (via search results; the pages can't be opened from this sandbox).

**Recommendation:**

- **Workers AI** first: model `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. It has no key, no bill and no retention.
- **Groq** as the optional second provider, with Zero Data Retention turned on. It needs no new code.
- **Gemini's free tier is rejected** because of human review of health-related questions.

The open question is answer quality: Llama 3.3 70B against the Claude-class models the gateway was tuned on. The 40-case held-out Coach eval can measure that. Running it once costs about 6,000 Neurons, which fits within one day's free allowance, but it needs your Cloudflare account.

## Proposed architecture

```
Phone browser (aura-up.pages.dev)
 ├─ everything local: workouts, food, progress, rule-based Coach (works with AI off)
 └─ Live AI (opt-in): POST /api/coach   ← same origin, no CORS, no third-party cookies
        │  only the categories switched on in Coach → Privacy, capped at MAX_CONTEXT_CHARS
        ▼
Pages Function functions/api/coach.ts  (Workers Free plan)
 1. beta access check (see decision below) → user key
 2. consent record for this user and consent version (D1)
 3. kill switch, per-minute / per-day / per-user / total budget reservation (D1, one atomic statement)
 4. duplicate and Stop handling (D1)
 5. shared safety screen → provider → shared answer validation → safety check of the answer
 6. stores counters only: never the question, the answer or the context
        ▼
Workers AI binding (no key)        or      Groq (key as an encrypted secret, ZDR on)
```

- **Same origin.** Pages Functions run on the site's own address. The browser sends the access cookie to its own origin, which Safari's tracking prevention doesn't block, and there is no public AI address on another host.
- **D1** (Cloudflare's SQLite, Free: 10 databases, 5 GB) takes over the Supabase tables the gateway uses: consent records, usage counters, request ids and the kill-switch setting.
  - The SQL functions in the Supabase migrations become single `UPDATE … RETURNING` statements, so two requests can't both take the last unit of quota.
  - Each AI request costs about 10 row reads and writes, far below D1's daily free allowance.
- **Spending.** On Workers Free, Cloudflare stops at the free Neuron allowance, so the bill can't exceed $0. The app's own daily and total budgets stop earlier still.
  - If the account were ever upgraded to Paid, those same app budgets cap spending. Upgrading would be your decision.
- **No unrestricted endpoint.** Every request without a valid beta credential gets 401 before any provider call. So does any request from another origin.
  - A missing consent record, the kill switch or a used-up budget returns the same specific errors the app already handles.
  - The client falls back to the local Coach in every one of those cases.
- **Supabase preserved.** The client picks its transport at build time:
  - `VITE_SUPABASE_URL` set → Supabase, as now;
  - `VITE_AI_GATEWAY=/api/coach` → this Worker;
  - neither → local only (today's guest site).

  No Supabase code is removed.

## The one product decision: how beta users prove who they are

Today a live-AI user must have a **verified email** (Supabase Auth). The Worker design must not quietly lower that bar, so here are the options plainly:

| | **A. Cloudflare Access, email one-time PIN** (recommended) | **B. Owner-issued invite codes** |
|---|---|---|
| Strength | Same as today: a verified email per person. The Worker checks Access's signed token (`Cf-Access-Jwt-Assertion`) against your team's public keys and the app's audience tag | **Weaker.** A long random code per friend, stored hashed and revocable. Anyone holding a code can use it, so it is a shared secret, not a verified identity |
| Cost | Zero Trust Free: up to 50 users, $0. **Community reports say the Free plan still asks for a payment method on file** (not charged). Not confirmed in official docs | $0, no card, nothing new to sign up for |
| Your steps | Turn on Zero Trust (Free) and decide about the card. Approve the access policy (list of allowed emails) | None beyond approving the deploy. I'd prepare codes with a script you never run |
| Limits | 50 users free. PIN emails come from Cloudflare | Per-code quotas and revocation limit misuse |

**Recommendation: A**, because it keeps the verified-email requirement. If you don't want a card on file, B works, but it is explicitly a weaker access model. I would label it that way in the app's privacy text and in the deploy workflow. It would not be adopted silently.

## Built so far (local only)

Built under your instruction to keep preparing the live Coach independently. Everything sits in `cloudflare/` and changes nothing the current app or the Supabase path uses.

| Piece | File | Tested by |
|---|---|---|
| Pages Function entry; serves only `/api/*` | `cloudflare/functions/api/[[path]].ts` | the runtime check below |
| Request handling: origin check, sign-in, consent, limits, kill switch; reuses the shared gateway unchanged | `cloudflare/coach/handler.ts` | `tests/cloudflare-gateway.test.ts` |
| Cloudflare Access sign-in check (option A): RS256 signature, issuer, audience, expiry, invited-email list | `cloudflare/coach/access.ts` | the same tests, with real signed tokens |
| D1 storage: consent, per-user and whole-app limits in one atomic statement, duplicate and Stop handling | `cloudflare/coach/store.ts`, `cloudflare/migrations/0001_coach.sql` | the same tests, including a parallel-request test that checks no budget is overshot |
| Workers AI adapter, JSON Mode, retry only on "busy" errors | `cloudflare/coach/workers-ai.ts` | the same tests, with a stand-in binding |

Two levels of checking:

- `npx vitest run tests/cloudflare-gateway.test.ts`: 25 tests on Node, with a SQLite stand-in for D1.
- `node scripts/cloudflare/runtime-check.mjs`: Wrangler bundles the Function exactly as a Pages deploy would, and Miniflare runs it in workerd, Cloudflare's own runtime, with a local D1. 12/12 checks pass. All outbound requests are answered locally: the Access keys, and a stand-in at Groq's address. **No real AI answer was produced.** The round trip proves the wiring, not the answer quality.

Only invited people get in. The emails are stored hashed, never in plain text, and no workout history is kept on the server.

Settings (Pages project → Settings → Variables and secrets):

| Name | Kind | Value |
|---|---|---|
| `ACCESS_TEAM_DOMAIN` | variable | `https://<team>.cloudflareaccess.com` |
| `ACCESS_AUD` | variable | the Access application's audience tag |
| `BETA_EMAILS` | secret | comma-separated invited emails |
| `APP_ORIGIN` | variable | the site address, e.g. `https://aura-up.pages.dev` |
| `AI_ENABLED` | variable | `true` to switch on; anything else is the kill switch |
| `AI_PROVIDER` | variable | `workers-ai` (default plan) or `groq` |
| `AI_MODEL` | variable | blank for `@cf/meta/llama-3.3-70b-instruct-fp8-fast` |
| `AI_API_KEY` | secret | only for Groq |
| `AI_PER_DAY`, `AI_PER_DAY_TOTAL`, `AI_MAX_OUTPUT_TOKENS` | variables | default to 10, 60 and 1200 |
| bindings `DB` (D1) and `AI` (Workers AI) | bindings | set in the Wrangler config |

Not built yet:

- the app's switch to this gateway (`VITE_AI_GATEWAY`) and the beta sign-in screen;
- the Wrangler config with the D1 and AI bindings;
- a deploy-workflow target that applies the D1 migration and uploads the Function. Today `wrangler pages deploy` runs from the repository root, so the guest deploy cannot pick the gateway up by accident;
- option B (invite codes);
- `rejectIfBusy`. It is not sent yet: I'll confirm the option name in Cloudflare's docs before the first real deploy.

## Work involved (all testable here before any account is used)

| Piece | Size | How it's tested without your account |
|---|---|---|
| `functions/api/coach.ts`: a `Deps` implementation on D1, plus the access check | ~200 lines | Vitest with an in-memory SQLite and mocked Access keys. The existing gateway tests run against it |
| D1 schema and quota statements | ~80 lines SQL | Concurrency tests that fire parallel reservations and check that no budget is overshot |
| Workers AI adapter (binding → `Provider`) | ~60 lines | Mocked binding: good answer, "JSON Mode couldn't be met", busy, timeout |
| Client transport (`VITE_AI_GATEWAY`) and Settings screen for beta sign-in | ~120 lines | e2e against a local Wrangler/Miniflare server with a mocked provider |
| Deploy workflow: the Function, D1 migration, dry-run plan, CSP unchanged (same origin) | — | Workflow tests and the existing dry-run mode |

Only two steps need your Cloudflare account, and only with your approval:

- the first real deploy;
- one real request, or the 40-case quality eval.

Both stay within the free allowance.

## Risks

- **Answer quality.** It may be below the models the prompts were tuned on. This is measured before any rollout, and the local Coach remains the fallback.
- **JSON Mode can fail on some questions.** The shared answer validator already rejects a malformed answer, and the client then uses the local Coach. I'd also send `rejectIfBusy`, so a busy model fails fast instead of queueing.
- **The free Neuron allowance is shared by all users** (~65 Llama 70B requests/day). The per-user daily limit must be set low, for example 10 for 5 friends. Groq can serve as overflow.
- **Access on the `pages.dev` address** needs Cloudflare's documented extra steps (Pages "known issues": protect the production hostname, not only previews). I would protect only `/api/*` so the guest site stays open.
- **Workers Free gives 10 ms of CPU per request**, and waiting on the network doesn't count. Token signature checks use the built-in Web Crypto. This must be confirmed in the first real deploy's logs.

## What I need from you

A decision on two points, and nothing else:

1. **Go or no-go** on building this design: Workers AI first, Groq optional, Gemini excluded.
2. **Access option A or B.** A may need a payment method on file with Cloudflare, with no charge.

If you approve, I'll build and test it locally and report back before anything is deployed.
