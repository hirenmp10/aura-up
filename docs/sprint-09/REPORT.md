# Sprint 09 report — live AI Coach for a friends-only site

> Historical setup. For the current private beta use the [Sprint 10 Google sign-in guide](../sprint-10/REPORT.md). Skip Zero Trust onboarding and Access permissions.

Branch `claude/sprint-09-live-coach` (built on `claude/sprint-08-hosting`, PR #10 not merged). `main` is unchanged. Nothing has been deployed: every Cloudflare run so far was a dry run.

**Status: LOCALLY VERIFIED, not LIVE_VERIFIED.** All AI answers in local and CI tests come from a declared stand-in provider and are labelled as such. Live verification needs the steps in "What you need to do".

## The 15 Sprint 09 items

| # | Item | State | Where |
|---|------|-------|-------|
| 1 | Workers AI backend | Done, tested locally | `cloudflare/coach/workers-ai.ts`, `handler.ts`; model `@cf/meta/llama-3.3-70b-instruct-fp8-fast` through AI Gateway `default` |
| 2 | D1 configuration and migrations | Done; migrations run in Miniflare and in the deploy job (`d1 migrations apply --remote`) | `cloudflare/migrations/`, `cloudflare/coach/store.ts` |
| 3 | Coach connected to the gateway | Done | `src/services/cloudflareGateway.ts`, `aiGateway.ts`, `pages/Coach.tsx` |
| 4 | Email OTP sign-in | Cloudflare Access One-time PIN, created by `cloudflare-private.mjs setup`. The app handles signed out, not invited and expired sessions ("Sign in again") | `scripts/hosted/cloudflare-private.mjs`, `ErrorBoundary.tsx` |
| 5 | Production, previews and the backend protected | One Access app covers `aura-up.pages.dev` and `*.aura-up.pages.dev`. The gateway also checks the Access JWT itself (RS256, audience, issuer, expiry, email list), so `/api/*` refuses requests even if Access is bypassed. The deploy gate checks host, a random preview and `/api/me` before and after the deploy | `cloudflare/coach/access.ts`, workflow `private` job |
| 6 | Auth, consent, isolation, deletion, privacy | Consent per terms version; hashed user key; no email, question, answer or context stored; one person cannot see or stop another's request; "Delete my AI records"; strict Origin check on writes | `store.ts`, `FriendsAccount.tsx` |
| 7 | Personalised coaching | The app sends goal, experience, equipment, avoided areas, recent sets and feelings for the exercise asked about, the plan for today, readiness and saved coach memory. Personal details (name, email, weight, health notes, photos) are never sent. Personalisation can be switched off | `src/services/coachContext.ts` |
| 8 | Home, Gym, Calisthenics, Resistance Tubes, Beast Mode | Unchanged; the regression suites pass | browser suites below |
| 9 | Adaptive recommendations and exercise feedback | Existing local engine (readiness, progression, safe swaps), plus model answers checked by the same action and safety rules | `src/engine/`, `coachActions.ts` |
| 10 | Offline fallback with truthful labels | Every answer is labelled Live AI, Local coach or Stand-in; network loss falls back to the local coach | `src/services/ai.ts`, `Coach.tsx` |
| 11 | Daily limits, global quota, kill switch | 10 questions per person per day, 40 for everyone, a per-minute limit, a monthly token budget, a 900-token output cap. Owners can pause the AI for everyone from Profile with no redeploy. `AI_ENABLED=false` is a second switch that takes effect on the next deploy | `handler.ts`, `FriendsAccount.tsx` |
| 12 | Deployment automation and rollback | `[deploy private]` / `[dry-run private]` / `[rollback private]` / `[evidence private]` markers on `deploy/hosted`, with an Access gate before and after the deploy and automatic rollback if the second gate fails | `.github/workflows/deploy-hosted.yml` |
| 13 | Free-tier limits checked against official docs | Done; table in `FRIENDS-SITE.md` with sources | below |
| 14 | Browser, mobile, integration, privacy and regression tests | Done | below |
| 15 | Live verification procedure | `[evidence private <ref>]` reads AI Gateway log metadata (never content) and reports LIVE_VERIFIED only for a Workers AI log entry with the configured model, success, not cached and output tokens > 0, matching the reference shown under the answer | `cloudflare-private.mjs evidence`, `FRIENDS-SITE.md` |

## Test evidence (local, 2026-12-21)

- Type checks: `tsc` for the app and for `cloudflare/` pass.
- Unit and component tests: 57 files, 823 tests pass (on Node 22.23 and on CI's Node 22.12), including 35 gateway tests and 20+ deployment-script tests.
- Gateway in the real Workers runtime (Miniflare, pinned Wrangler 4.176.1): 17 of 17 checks pass. They cover the Access JWT, Origin, consent, limits, `/api/me`, owner pause and resume, and deletion keeping this month's quota.
- Friends-site browser run: 23 of 23 checks pass. It uses the built site behind a local Access stand-in, with sign-in, consent, a question answered through the gateway, account panel, delete records, sign out and expired session.
- Regression browser suites: guest site 16/16, coach card 7/7, player 11/11, ranges 17/17, responsive 104/104, mobile 112/112.
- Coach evaluations: 528 cases, 0 failed; the held-out set runs clean.
- Workflow lint (actionlint) is clean. A secret scan of the diff found nothing.

## CI

- GitHub Actions runs Node 22.12, where the built-in SQLite used by the test database stand-in binds only plain `?` placeholders. D1 (and newer Node) also accept numbered `?1`, which the gateway uses. The stand-in now rewrites `?N` to `?`. I reproduced the failure on Node 22.12 and confirmed the fix: 57 files and 823 tests pass there and on Node 22.23. Only the test stand-in changed; the gateway code did not, and D1 itself supports `?N`.
- The first `deploy/hosted` rehearsal found a second CI-only problem: Wrangler 4.176.1 requires Node 22.19 or later, and the workflow pinned 22.12. The steps that run Wrangler (the gateway's runtime check, the guest Pages job and the friends-only job) now use Node 22.19.0; the app is still built and tested on 22.12. This also fixes a latent fault in the guest deploy, which ran an unpinned `wrangler@4` on 22.12 and would have failed on a real deploy. Every Wrangler call now uses the one pinned version, and a test checks that each Wrangler write is guarded by the dry-run switch.
- Two Windows-only CI faults were fixed. A diagnostic step failed when the runner had no Docker engine, and a test that starts bash eight times exceeded 5 s on Windows.
- **Final CI results.** All of these passed: Setup verification (Windows + Linux) on Sprint 09 `1f8a9ea` (run 50832876051) and on Sprint 08 `cc71666` (run 50832871672). Integration (real Supabase stack) on Sprint 08 `cc71666` (run 50832867456) and on Sprint 09 `2c2ff9e` (run 50831376906). Sprint 09's later commits touch only the hosted scripts, workflow, tests and docs, which the setup-verification run covers.
- `deploy/hosted` rehearsal `[dry-run private]` (run 50832029397, read-only) passed its checks, tests and build, and ran the gateway in Cloudflare's runtime. It then read the account:
  - token active, expires 2027-12-21
  - Pages readable; project `aura-up` not created yet
  - BETA_EMAILS empty
  - the token can't read Access
  - the token can't read D1
  Run 50835850110 (after the first round of account changes) showed the same gaps. Cloudflare refused D1 and Access with code 10000 (missing permission), and neither invite-list secret was visible to the workflow, as a secret or as a variable. Run 50832977532 also confirmed the token can read AI Gateway. These are blockers 2 and 3 below; Zero Trust onboarding (blocker 1) can only be checked once the token can read Access.

## Blockers (need you)

Latest read-only rehearsal (run 50839199312, attempt 3, after your token and secret updates):

- Token active; Pages, D1 and AI Gateway readable. A dry run reads only, so the Edit permissions are first used by the real deploy.
- BETA_EMAILS: 2 invited emails. OWNER_EMAILS: 1 owner.
- D1 database `aura-up-coach` doesn't exist yet; the real deploy creates it.
- **Remaining blocker: Zero Trust is not set up on the account.** Cloudflare answers "Access is not enabled" (HTTP 403, code 9999). Earlier versions of the check showed this as a missing permission; it now says what it is. Your Access permissions can't be checked until Zero Trust exists.

What to do: Cloudflare dashboard → **Zero Trust** → choose a team name → choose the **Free** plan. This is the step that asks for payment details; Cloudflare's Free plan isn't charged.

## Expected cost: $0

On the Workers Free plan, extra use is refused, never billed.

| Service | Free allowance | Our worst case per day |
|---|---|---|
| Workers AI | 10,000 Neurons/day | 40 questions × about 400 Neurons ≈ 16,000 at the extreme. That is refused past 10,000, not billed. Typical use is about 165 per question, about 6,600 |
| Workers / Pages Functions | 100,000 requests/day | a few hundred |
| D1 | 5M rows read, 100,000 written per day; 5 GB | under 1,000 rows |
| Access (Zero Trust Free) | up to 50 users (Cloudflare's plans page; the docs don't give a number) | your friends list |
| AI Gateway logs | free | metadata only |

If you ever move the account to Workers Paid, Workers AI past 10,000 Neurons costs $0.011 per 1,000 Neurons. The 40-a-day cap keeps that under about $0.07 a day.

## What you need to do (in order)

1. Cloudflare dashboard → Zero Trust → choose the Free plan (this is the payment-details screen).
2. Edit the existing API token (Cloudflare → My Profile → API Tokens) to add the three permissions above.
3. GitHub → Settings → Environments → hosted: add `BETA_EMAILS` and `OWNER_EMAILS`.
4. Tell me "approve deploy private". I then push `[deploy private]`, which runs the gates and rolls back on failure.
5. Open the site, sign in with the emailed code, ask one question using made-up details, and send me the "ref …" shown under the answer. I then run `[evidence private <ref>]` and report LIVE_VERIFIED only if Cloudflare's log confirms it.

The public guest site stays on hold until step 5 passes.
