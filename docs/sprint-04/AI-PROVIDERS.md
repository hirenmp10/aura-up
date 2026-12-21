# Sprint 04: AI providers for the Coach

Documentation was read on 2026-12-20. Prices, limits and terms change often, so check the provider's own page before relying on a number.

## How the providers plug in

The Coach gateway is `supabase/functions/coach`. A provider only drafts the reply. Every other step stays the same whichever provider you pick:

- consent check;
- per-user and monthly quotas;
- safety screening;
- output validation;
- the cancel switch;
- logging the request in `ai_requests`.

The gateway rejects any reply that does not fit the action schema with `502 invalid_response`. It never shows such a reply to the user. Safety questions are answered locally, and the provider is not called.

| `AI_PROVIDER` | Adapter | Endpoint used |
| --- | --- | --- |
| `anthropic` (default) | `_shared/anthropic.ts`, official SDK | Anthropic Messages API, structured output |
| `groq` | `_shared/openai-compatible.ts` | `https://api.groq.com/openai/v1/chat/completions` |
| `gemini` | same | `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` |
| `openrouter` | same | `https://openrouter.ai/api/v1/chat/completions` |
| `ollama` | same | `http://host.docker.internal:11434/v1/chat/completions` (local only) |
| `openai-compatible` | same | `AI_BASE_URL` (required), and its host named exactly in `AI_ENDPOINT_APPROVED` |

The OpenAI-compatible adapter behaves as follows:

- It sends `response_format: {type: "json_schema", json_schema: {name: "coach_reply", strict: true, schema}}` with the same schema and system prompt as Anthropic.
- The key goes only in the `Authorization` header.
- `AI_BASE_URL` must use https. Plain http is accepted only for this machine (localhost or `host.docker.internal`).
- Since Sprint 07, an address other than the provider's documented one also needs `AI_ENDPOINT_APPROVED=<exact host>`
  (or, for a test stand-in, `AI_SIMULATED=true`). Otherwise the Coach stays offline. See `docs/sprint-07/LIVE-AI-READINESS.md`.
- A URL that contains credentials, a query or a fragment is refused.
- Statuses 408, 429 and 5xx are retried, within `AI_RETRIES`.
- A refusal or a `content_filter` finish is treated as a refusal.
- A reply that was cut off or isn't valid JSON counts as no answer.

The schema meets strict-mode rules: all 22 objects are closed and every field is required. It has 28 `anyOf` branches, nests 11 levels deep and is about 4.7 K characters long. With the system prompt, each request starts at roughly 2 K input tokens before the user's context is added.

## Comparison

| | Anthropic `claude-sonnet-5-5` | Groq `openai/gpt-oss-120b` | Gemini (free tier) | OpenRouter `:free` models | Ollama (local) |
| --- | --- | --- | --- | --- | --- |
| Cost | Paid: $2 / $10 per M tokens, about $0.007 a request | Free tier | Free tier | Free models | Free (your hardware) |
| Free limits | None | 10 requests/min, 100 requests/day, 8 K tokens/min and 200 K tokens/day for the whole account | Per model, shown in AI Studio | 20 requests/min, 50 requests/day (1 000/day once $10 of credit has been bought) | Your machine |
| Schema enforcement | Strict, constrained | Strict, constrained (`strict: true` only on gpt-oss-20b/120b) | Subset of JSON Schema; a very large or deeply nested schema can get `400 INVALID_ARGUMENT` | Depends on the model behind it | `response_format` supported; quality depends on the model |
| Use of your data | Not used for training by default (API terms) | "Customer data: not retained by default" (except abuse monitoring or features you opt into) | **Free tier: content used to improve Google's products**; paid tier: not used | Depends on the upstream provider | Stays on your machine |
| Quality for the Coach | Best tested (Sprint 03 evaluation) | Good reasoning model, not evaluated yet | Not evaluated | Varies | Varies; needs a large model |
| Reaches a hosted app | Yes | Yes | Yes | Yes | No: the hosted gateway can't reach your PC |

## Recommendation

1. **Free and private enough for friends: Groq `openai/gpt-oss-120b`.**
   - Strict schema is enforced by constrained decoding.
   - Groq does not retain data by default.
   - 100 requests a day for the whole account covers 5 friends at the planned 10 requests a day each.
   - The 8 K tokens/min limit is tight, so set `AI_MAX_OUTPUT_TOKENS=1500`, `AI_REASONING_EFFORT=low` and `AI_PER_MINUTE=2`.
   - If you see 429 errors, lower `AI_PER_MINUTE` further.
2. **Best quality: Anthropic `claude-sonnet-5-5`.** It is paid, so it is used only after you approve spending. See `LIVE-AI-ACTIVATION.md`.
3. **Gemini free tier only with synthetic data.** Google may use free-tier content to improve its products, which is not acceptable for friends' fitness data. Its schema-size limit may also reject our schema; this is untested.
4. **Ollama for offline experiments on your own PC.** The hosted app cannot reach it.

Live replies from these providers have not been evaluated. The Sprint 03 evaluation used Anthropic only. Before friends use another provider, run the 20 fixed synthetic questions from `LIVE-AI-ACTIVATION.md` §6 against it. It is free on Groq, but it still needs your key and your go-ahead.

## Configuration examples

These settings go in `supabase/functions/.env` locally, or in Supabase secrets when hosted. Only you paste the key, into that file or into the secrets form; never into chat, a command line, `.env.local` or a `VITE_` variable.

```dotenv
# Groq (free tier)
AI_ENABLED=true
AI_PROVIDER=groq
AI_MODEL=openai/gpt-oss-120b
AI_API_KEY=            # from console.groq.com → API Keys
AI_REASONING_EFFORT=low
AI_MAX_OUTPUT_TOKENS=1500
AI_PER_MINUTE=2
AI_PER_DAY=10
```

```dotenv
# Gemini (synthetic data only)
AI_ENABLED=true
AI_PROVIDER=gemini
AI_MODEL=gemini-2.5-flash   # check the current list in AI Studio
AI_API_KEY=                 # from aistudio.google.com → Get API key
# If Gemini rejects the schema with 400 INVALID_ARGUMENT, set this. The gateway still validates every reply:
# AI_STRICT_SCHEMA=false
```

```dotenv
# Ollama on this PC (local stack only)
AI_ENABLED=true
AI_PROVIDER=ollama
AI_MODEL=gpt-oss:20b
AI_API_KEY=ollama           # Ollama ignores it, but the gateway needs a value
```

```dotenv
# Anthropic (paid, needs your spending approval)
AI_ENABLED=true
AI_PROVIDER=anthropic
AI_MODEL=claude-sonnet-5-5
AI_API_KEY=
```

After you change the file, run setup again (`Setup Aura-Up.cmd`). It sees that the file changed and restarts the local stack without deleting data. For the hosted project, the deploy workflow loads the secrets (see `HOSTING.md`).

## What was tested here

| Check | Evidence |
| --- | --- |
| Request shape: model, strict schema, the key only in the header, reasoning effort | `tests/ai-openai-compatible.test.ts` (7 tests) |
| Refusals, cut-offs, bad JSON, retryable statuses, abort | same |
| URL safety (https only; no credentials, query or fragment; http only for this machine) | same |
| Gateway rejects an invalid action from the provider (502) | same |
| End to end in the real local stack: browser → gateway (Edge runtime) → adapter → a synthetic stub server → reply shown as "AI answer" | `scripts/e2e/walkthrough.mjs` step 13; the stub is `scripts/e2e/openai-stub.mjs` and labels its reply "not a real AI" |
| Real Groq, Gemini, OpenRouter or Anthropic replies | **Not tested**: no keys here, and no paid requests were made |
