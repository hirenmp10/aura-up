# Live AI: provider readiness and the smoke test

Date: 2026-12-21. Branch `claude/sprint-07-live-ai`. **No request was sent to any AI provider.** Every statement below is
labelled with where it comes from. Provider documentation sites (console.groq.com, groq.com, ai.google.dev) cannot be
opened from this build environment; official SDK source on GitHub and the npm registry can.

## 1. Providers

| | Groq (recommended for the beta) | Anthropic | Google Gemini | Offline coach |
|---|---|---|---|---|
| Cost | Free tier, no card (read 2026-12-20, `docs/sprint-04/AI-PROVIDERS.md`; re-check on console.groq.com) | Paid per token; needs your spending approval | Free tier exists (not re-read today) | Free, always on |
| How the app calls it | `AI_PROVIDER=groq`, OpenAI-compatible adapter | `AI_PROVIDER=anthropic`, official SDK `@anthropic-ai/sdk@1.23.0` (the current npm release, checked today) | `AI_PROVIDER=gemini`, OpenAI-compatible endpoint `generativelanguage.googleapis.com/v1beta/openai` | Built into the app |
| Model ID | `openai/gpt-oss-120b` (also `openai/gpt-oss-20b`) — listed in `groq/groq-python` `completion_create_params.py` | `claude-sonnet-5-5` (or `claude-haiku-5-5`, cheaper) — listed in the 1.23.0 SDK types | `gemini-3.8-flash` — used throughout `googleapis/js-genai` README | – |
| Structured output | `response_format: json_schema, strict: true` (SDK documents it; whether our schema fits the strict subset needs one live request) | `output_config.format: json_schema` (present in SDK 1.23.0 types) | `response_format: json_schema` on the compatible endpoint — **unverified**, needs one live request | Fixed rules |
| Output limit field | `max_completion_tokens` (SDK marks `max_tokens` deprecated; fixed in Sprint 06) | `max_tokens` | `max_tokens` | – |
| Effort | `reasoning_effort: low` (SDK: low/medium/high for gpt-oss) | `output_config.effort: low` | `reasoning_effort` — unverified | – |
| Refusals | Ordinary error → offline answer | `stop_reason: refusal` → reported, never retried or rerouted | Ordinary error → offline answer | – |
| Limits we enforce | Per user: `AI_PER_MINUTE`, `AI_PER_DAY`, monthly tokens; global monthly tokens; max output tokens; timeout | same | same | – |
| Privacy | Provider sees the question and the context the user allowed (personalisation can be switched off). No key ever reaches the browser. | same | same; free-tier data terms to be checked before use | Nothing leaves the device |

**Recommendation:** Groq `openai/gpt-oss-120b` for the free private beta; Anthropic only after an explicit spending
decision. Gemini is wired but its structured-output behaviour on the compatible endpoint is unverified.

## 2. What happens when the provider fails

The app always answers. A timeout, provider error, refusal, invalid or unsafe reply, rate limit, quota, consent
problem or the owner's pause switch all produce the app's offline answer with a short notice (tested in
`tests/ai-*.test.ts`, `tests/beta-protection.test.ts`, and stage 11 below, where a provider timeout fell back offline).

The owner can see these failures: each provider or server failure writes one line to the `coach` function log in the
Supabase dashboard, for example `{"fn":"coach","error":"provider_error","status":502,"provider":"groq","model":"…","detail":"provider request failed (401)"}`.
A 401 there means the key is wrong; a 429 means the provider's free limit was reached. A line never holds a user id,
the question, the answer or the provider's own message (tested in `tests/beta-protection.test.ts`). Problems the
person causes themselves, such as no consent or their own limit, are not logged.

## 3. Automated live-provider smoke test

`scripts/e2e/live-smoke.mjs` drives the real app in a browser with a synthetic account:

1. gateway reports a provider and model (no AI request);
2. a synthetic, confirmed account is created with the service key, signs in, completes onboarding;
3. AI consent is switched on in Privacy and checked on the server;
4. one workout question → the reply must be HTTP 200, schema-valid, carry server evidence, be labelled truthfully (“AI answer”, or “Simulated AI answer” for a stand-in), with a workout card;
5. the card is confirmed; the workout must be on Home after a reload **and** on a second browser (another device);
6. consent is withdrawn: the app must send no further request, and a direct request must get `403 no_consent`;
7. the synthetic account (and its allowlist entry) is deleted.

**Verdicts.** A model name proves nothing: a stand-in can call itself `claude-…`, and a real provider can be given any
name. So the verdict rests only on what the gateway reports from its **server-side** configuration and from the
provider's **own response** (`scripts/e2e/live-smoke-lib.mjs`, tested in `tests/ai-verification.test.ts`):

| Verdict | Meaning |
| --- | --- |
| `OFFLINE` | The gateway says AI is off or paused; the app uses its offline coach. Nothing is sent. |
| `SIMULATED` | The function was started with `AI_SIMULATED=true` (a declared stand-in: the local stub). The app labels these answers "Simulated AI answer (test stand-in)". Can never become a live verdict. |
| `CONFIGURED` | A real provider's address is configured. Nothing has been sent yet. |
| `PROVIDER_RESPONSE` | The configured provider answered with its own identifiers (request id or response id) and the reply metadata matches the status. |
| `LIVE_VERIFIED` | All of the following: a provider response from the provider's **official** address; the provider's **request id**; a reported model matching the configured one (exactly, or an Anthropic alias's dated snapshot such as `claude-haiku-4-5` → `claude-haiku-4-5-20251001`; Groq's namespaced ids must match exactly); an authorised run (`LIVE_SMOKE_CONFIRM`); and every end-to-end check passed. |
| `UNKNOWN` | The report is missing, malformed, contradictory, from an older gateway, or from a custom address. It keeps every spending safeguard. |
| `FAILED` | The request got an error or an invalid answer, or an end-to-end check failed. |

**Server-side evidence** (`supabase/functions/_shared/endpoint.ts`, `gateway.ts`):

- **Explicit simulation.** Only `AI_SIMULATED=true` declares a stand-in. A simulation pointed at an official
  provider address is refused, so a billed request can't be reported as fake. The hosted deploy workflow can't set it.
- **Controlled addresses.**
  - Each provider's documented address is `official`.
  - Ollama on this machine is `local`.
  - Any other address must be named exactly in `AI_ENDPOINT_APPROVED`, and is then reported as `custom` (UNKNOWN).
  - An undeclared address leaves the Coach offline and logs one line saying why. This covers a stray
    `ANTHROPIC_BASE_URL`, a look-alike host or plain HTTP.
  - The Anthropic client is given the resolved address explicitly, and no provider ever falls back to another.
- **Provider identifiers.** Anthropic's request id (the SDK's `request-id` header), message id and model;
  Groq/OpenAI-style `x-request-id`, completion id and model. Only short identifier-shaped strings are kept, and a
  value containing the API key is dropped. They are returned in the reply's `meta.evidence`, never logged, and never
  invented when the provider gives none.

**Where it runs**

- Locally / CI against the stub: integration stage 11 (SIMULATED).
- Against the hosted app: the `live-ai-smoke` job in `deploy-hosted.yml`, only when the newest commit on
  `deploy/hosted` contains `[live-smoke]` (or the dispatch box is ticked). It reads the service key with your Supabase
  access token, masks it, and uploads only the summary, results and screenshots of synthetic data.
