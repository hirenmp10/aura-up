# Private beta readiness: live AI and hosting

Branch `claude/sprint-06-beta-readiness` (local only, not pushed). Base: `development/ai-coach-latest` @ `f03d130`.
Nothing was deployed, no hosted resource was created, and no AI provider was called.

## 1. Live AI: the simplest free path

**Groq, model `openai/gpt-oss-120b`, through the existing OpenAI-compatible adapter.** No code change is needed to switch it on: the Coach
gateway keeps consent, quotas, safety screening, schema validation, cancellation and logging whichever provider drafts the reply.

### Compatibility, checked against Groq's official SDK source

Groq's documentation site could not be opened from this build environment (its hosts are outside the network allowlist). Instead,
the request parameters were read from Groq's official Python SDK on GitHub
(`groq/groq-python`, `src/groq/types/chat/completion_create_params.py`, `main`, read 2026-12-21):

| What the adapter sends | What the SDK documents | Result |
|---|---|---|
| `response_format: {type: "json_schema", json_schema: {name: "coach_reply", strict: true, schema}}` | `json_schema` "enables Structured Outputs which ensures the model will match your supplied JSON schema"; `strict` "Only a subset of JSON Schema is supported"; `name` up to 64 of a-z, A-Z, 0-9, `_`, `-` | Compatible. Whether our schema fits the strict subset is only provable with one live request. |
| `reasoning_effort: "low"` | "openai/gpt-oss-20b and openai/gpt-oss-120b support 'low', 'medium', or 'high'. 'medium' is the default value." | Compatible |
| `max_tokens` | "Deprecated in favor of `max_completion_tokens`" | **Fixed in this sprint**: Groq now gets `max_completion_tokens` (commit `1c37ee8`, tested) |
| `openai/gpt-oss-120b` as the model | Listed among the SDK's model names | Compatible |

Free-tier rate limits, data retention and the no-card sign-up were read from Groq's pages on 2026-12-20 (`docs/sprint-04/AI-PROVIDERS.md`)
and could not be re-read today. Check them on console.groq.com before the beta.

### What Groq needs from you

| Item | Where | Notes |
|---|---|---|
| Groq account | console.groq.com (sign in) | Free tier |
| API key | console.groq.com → API Keys → Create | Shown once. Paste it only into the GitHub **`hosted` environment secret `AI_API_KEY`** (github.com/hirenmp10/aura-up → Settings → Environments → hosted). Never into chat. |
| Variables, same screen | `AI_ENABLED=true`, `AI_PROVIDER=groq`, `AI_MODEL=openai/gpt-oss-120b`, `AI_REASONING_EFFORT=low`, `AI_MAX_OUTPUT_TOKENS=1500`, `AI_PER_MINUTE=2`, `AI_PER_DAY=10` | Not secret |

Before friends use it: one real request to confirm the schema is accepted, then the 20 fixed synthetic questions
(`docs/sprint-04/LIVE-AI-ACTIVATION.md` §6). Both are free on Groq but each needs your go-ahead, because they are the first real calls.

Anthropic `claude-sonnet-5-5` stays the best-tested option and is paid: it needs your spending approval first.

## 2. Hosting: what is ready

Everything is prepared in `.github/workflows/deploy-hosted.yml` and `docs/sprint-04/HOSTING.md`. It runs only from a `deploy/hosted` branch,
starts with a dry run, never touches `main`, never resets data, never unsets a secret and never replaces SMTP set in the dashboard.

| Part | Automated by the workflow | You |
|---|---|---|
| Supabase database | All 15 migrations, in order, add-only (backend job runs **before** the app is published, which migration 15 needs) | Create the free project |
| Supabase Auth | Site URL, redirects, friends-only sign-up hook, Brevo SMTP if none is set | Brevo sender verification |
| Friends allowlist | Adds `FRIEND_EMAILS` (never printed) | List the emails |
| Edge Functions | Deploys `coach` and `account`; sets only the AI values you provided | – |
| Cloudflare Pages | Builds, scans the bundle for secrets, publishes | Create the free account and token |
| Smoke test | Opens the published app | – |

## 3. Exact account requirements

Each is a sign-in or a paste into the provider's own screen. No terminal, no chat.

| # | Account | Cost | You get | Paste into (GitHub → Settings → Environments → `hosted`) |
|---|---|---|---|---|
| 1 | Supabase (free project, region near your friends) | $0 | project ref, publishable key | variables `SUPABASE_PROJECT_REF`, `VITE_SUPABASE_ANON_KEY` |
| 2 | Supabase → Account → Access Tokens | $0 | access token | secret `SUPABASE_ACCESS_TOKEN` |
| 3 | Cloudflare (free) → API token "Account · Cloudflare Pages · Edit" | $0 | account id, token | secrets `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` |
| 4 | Brevo (free) → verified sender, SMTP key | $0 | SMTP login, key, sender | secrets `SMTP_USER`, `SMTP_PASS`, `SMTP_ADMIN_EMAIL` |
| 5 | Friends' email addresses | – | – | secret `FRIEND_EMAILS` |
| 6 | GitHub environment `hosted`, deployment branch `deploy/hosted` | $0 | – | – |
| 7 | Optional: Groq (above) | $0 | API key | secret `AI_API_KEY` + variables |

Then two approvals in this chat: "create deploy branch" (dry run, I report the log) and "deploy".

## 4. Known limits for the beta

- Supabase Free pauses after a week without activity and has no automatic backups.
- Groq free tier: about 100 requests a day for the whole account (as read on 2026-12-20).
- Nutrition values are all unverified estimates, shown as approximate (`NUTRITION-PROVENANCE.md`).
- No exercise has a demonstration video yet; written guides only (`EXERCISE-DEMONSTRATIONS.md`).
- Preference sync (migration 15) is tested on a disposable local database (PGlite) and the sync engine, not yet against the
  real Supabase stack in CI; the integration workflow should run on this branch once it is pushed.
