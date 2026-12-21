# Friends-only Aura-Up with a live AI Coach — setup, limits and verification

> Historical setup. For the current private beta use the [Sprint 10 Google sign-in guide](../sprint-10/REPORT.md). Skip Zero Trust onboarding and Access permissions.

The friends-only site is one Cloudflare Pages project:

- **The app.** The same PWA as the guest site, built with `VITE_AI_GATEWAY=cloudflare`. Workouts, meals, photos and progress stay in the browser.
- **The AI gateway.** Pages Functions under `/api` (`cloudflare/functions`, `cloudflare/coach`).
  - It calls **Workers AI** (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, JSON mode) through the account's AI Gateway `default`.
  - It keeps consent, Stop request IDs and daily counts in **D1** (`aura-up-coach`). It stores no questions, answers or fitness data.
- **Cloudflare Access in front of everything.** That covers the site, every preview address (`*.aura-up.pages.dev`) and `/api`.
  - Login is by an email one-time code, and only for the invited emails.
  - The gateway checks Access's signed token itself (issuer, audience, expiry, invite list). So a direct request to the backend is refused even if Access were misconfigured.

Nothing is deployed until you approve `[deploy private]`. The guest site stays on hold.

## What you do (logins, one payment-details screen, secrets, approvals)

1. **Zero Trust onboarding (one time, your decision).**
   - In the Cloudflare dashboard, open **Zero Trust**, pick a team name and choose the **Free** plan.
   - Cloudflare's own onboarding text says: *"Complete your onboarding by selecting a subscription plan and entering your payment details. If you chose the Zero Trust Free plan, this step is still needed but you will not be charged."* (cloudflare-docs, `partials/cloudflare-one/choose-team-name.mdx`).
   - Your instruction was to stop at any payment-details step, so I haven't done this and can't. Nothing else is blocked by it until the real deploy.
2. **Widen the existing API token, with exact permissions and nothing unrestricted.**
   - In My Profile → API Tokens, edit the token saved as `CLOUDFLARE_API_TOKEN` and add:
     - **Account · D1 · Edit**: create the database, apply migrations.
     - **Account · Access: Apps and Policies · Edit**: the Access application and its invite policy.
     - **Account · Access: Organizations, Identity Providers, and Groups · Edit**: turn on email one-time codes.
     - **Account · AI Gateway · Read**: the read-only live evidence check (already on the token: confirmed by the 2026-12-21 rehearsal).
   - Keep the existing Pages permission. The token value doesn't change, so the GitHub secret stays as it is.
3. **Two secrets in GitHub.** In Settings → Environments → **hosted** → Add environment secret:
   - `BETA_EMAILS`: your friends' emails, comma-separated.
   - `OWNER_EMAILS`: your own email. Owners get the usage view and the emergency AI switch, and are invited automatically.
4. **Approve the real deploy** when the dry run is green. I push a commit with `[deploy private]` to `deploy/hosted` only after you say so.
5. **One synthetic question**, after the deploy.
   - Open the site in a private window, sign in with the code from your email, and complete onboarding with made-up values.
   - Allow AI under Coach → Privacy and ask one open question, for example *"Design a strategy to keep my training enjoyable and consistent"*.
   - The answer shows `AI answer · @cf/meta/llama-3.3-70b-instruct-fp8-fast · ref …xxxxxxxx`. Tell me the 8 characters after `ref …` if you like; it's optional.

## What the workflow does (`.github/workflows/deploy-hosted.yml`, target `private`)

| Marker on `deploy/hosted` | Writes? | What happens |
| --- | --- | --- |
| `[dry-run private]` | no | Tests, type-checks and runs the gateway in workerd, then builds. It reads the token, Zero Trust, Access, D1 and Pages, and prints exactly what is missing or would be created. |
| `[deploy private]` | yes (needs your approval) | 1. Creates the Pages project if missing.<br>2. Switches on email codes and creates or updates the Access app (`host` and `*.host`, invited emails only, 7-day session, HttpOnly cookie).<br>3. Creates D1, writes the Pages config and applies migrations (they only add).<br>4. **Gate:** the site, a random preview address and `/api/me` must redirect to the Access login, or nothing is published.<br>5. Sets the invite list as Pages secrets, then uploads.<br>6. **Gate again** on the new deployment, with **automatic rollback** if it isn't protected. |
| `[rollback private]` | yes | Puts the previous successful production deployment back. D1 is left as it is. |
| `[dry-run rollback private]` | no | Shows which deployment a rollback would restore. |
| `[evidence private]` or `[evidence private <ref>]` | no | Reads Cloudflare's AI Gateway log for the last 24 h: time, model, status and token counts. Prompts and answers are never fetched. |

- Emails never appear in logs; only counts are shown.
- The secrets file is mode 600 and deleted in every case.
- `cloudflare/wrangler.toml` is generated per deploy and git-ignored.

## Limits and kill switches

| Control | Default | Where |
| --- | --- | --- |
| Questions per friend per day | 10 | `AI_PER_DAY` (hosted variable) |
| Questions per day, everyone | 40 | `AI_PER_DAY_TOTAL` |
| Questions per friend per minute | 5 | `AI_PER_MINUTE` |
| Max answer length | 900 tokens | `AI_MAX_OUTPUT_TOKENS` |
| Monthly token budgets | per friend and total | `AI_MONTHLY_TOKENS_PER_USER`, `AI_MONTHLY_TOKENS_TOTAL` |
| Emergency switch, instant | Owner toggle in Profile → Account | D1 `ai_settings` |
| Emergency switch, on next deploy | `AI_ENABLED=false` | hosted variable |
| Hard stop | Cloudflare refuses Workers AI past 10,000 Neurons/day on the Free plan; no charge | Cloudflare |

- When the AI is paused, over a limit, or refused by Cloudflare, the Coach answers from the app's own rules and labels the answer "Local answer". It never shows an AI label for those answers.
- "Delete my AI records" removes your consent and request IDs. This month's counts stay, so deleting can't reset the limits.

## Free-tier check (Cloudflare's docs, read from github.com/cloudflare/cloudflare-docs on 2026-12-21)

| Service | Free allowance | Past the allowance on Free | Aura-Up's use |
| --- | --- | --- | --- |
| Workers AI | 10,000 Neurons/day (`workers-ai/platform/pricing`) | "Upgrade to Workers Paid": requests fail, nothing is charged | llama-3.3-70b-fp8-fast costs 26,668 Neurons per M input and 204,805 per M output tokens.<br>A typical coach request (~3,500 in / ~350 out) is ≈ 165 Neurons; a worst case (8,000 / 900) is ≈ 400.<br>40 questions/day ≈ 6,600 Neurons typical. |
| Pages Functions | Count as Workers requests: 100,000/day, 10 ms CPU (`pages/functions/pricing`, `workers/platform/limits`) | Requests fail until midnight UTC | Only `/api/*` runs a Function. Static files are "free and unlimited". |
| D1 | 5 M rows read/day, 100,000 rows written/day, 5 GB total, 10 DBs, 500 MB per DB (`partials/workers/d1-pricing`, `d1/platform/limits`) | Queries fail until reset | A few rows per question. Request IDs are cleaned after 24 h, counts after 62 days. |
| AI Gateway | Free on all plans; 10 gateways on Free (`ai-gateway/reference/limits`) | — | Uses the auto-created `default` gateway, logs on, cache off. |
| Access | Zero Trust Free plan (Cloudflare's plans page says up to 50 users; the docs don't state the number) | — | One app and one policy. The onboarding asks for payment details even for Free. |

**Expected cost: $0 a month.** It stays $0 as long as nobody moves the account to Workers Paid or a paid Zero Trust plan; I won't, and the workflow can't.

- One unavoidable caution: Cloudflare's docs say Workers AI has no local simulation, and that `wrangler dev` calls to it are real and billed. Every local test here uses a declared stand-in instead, and nothing ran against Workers AI.
- 40 worst-case questions in one day would exceed 10,000 Neurons. The last ones would then fail on the Free plan, at no charge, and get a local answer.

## Verifying the live AI honestly

LIVE_VERIFIED is reported only by `[evidence private]`, from Cloudflare's own AI Gateway log. All of these must hold for at least one call in the last 24 h:

- provider `workers-ai`;
- the configured model;
- `success: true`;
- not cached;
- output tokens > 0;
- with a ref given, a log ID ending in it.

Local tests can't produce that verdict. The browser test labels its answers "Simulated AI answer (test stand-in)", and the app never shows a `ref` for a declared simulation.
