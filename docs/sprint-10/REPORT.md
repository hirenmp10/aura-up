# Sprint 10 — Google sign-in replaces Cloudflare Access

Branch `claude/sprint-10-google-auth` (from Sprint 09 e0af144). Nothing merged or deployed.

## Done
- **Server auth** (`cloudflare/coach/auth.ts`, `gate.ts`, `functions/_middleware.ts`, migration `0002_sessions.sql`):
  Google ID tokens verified with `jose` (RS256 via Google's keys, issuer, audience, expiry, nonce, verified email);
  each token single-use (`jti`); invite list (BETA_EMAILS ∪ OWNER_EMAILS) re-checked every request; D1 sessions
  (hashed token, `__Host-` HttpOnly cookie, 7-day absolute / 72-hour idle expiry); logout, logout-everywhere,
  owner "sign everyone out"; owner AI kill switch kept. Every page, file and preview is gated; missing config or a
  D1 error fails closed; previews can't sign in.
- **App**: any 401 = signed out; sign-out removes the service worker and caches; each account's on-device data is
  kept under its own key (shared-browser isolation).
- **Deploy**: Access removed from script and workflow; checks `GOOGLE_CLIENT_ID`; sets Pages `fail_open=false`;
  writes `_routes.json` (`/*`); post-publish gate checks site, a built file, `/api/me` and the deployment URL, then
  rolls back or publishes a closed page.

## Local verification on 21 December 2026

- The handoff commit passed all 857 tests. Two origin checks and separate deployment marker cases bring the total to 874 across 58 files. Both TypeScript projects and actionlint passed.
- Local workerd passed 28/28 checks. The full Chromium Pixel 7 emulation passed 27/27, including re-entry, multi-device logout, local logout, account switching and CSP. Google and AI used test doubles. This does not establish real Google sign-in, Safari support or live inference.
- Coach evaluation passed 528/528 cases. All 40 held-out cases passed both deterministic and simulated runs. A 24-user, 10-week simulation generated 720 sessions with zero invalid sessions.

## Coach review

- `tests/modes.test.ts` and `tests/coach-review.test.ts` cover goal-based planning, Beast Mode, recovery and equipment constraints. `src/engine/modes.ts` defines 10, 15, 20, 25 and 30 lb. `tests/tubes-journey.test.ts` covers progression, avoiding stacked tubes and requiring saved anchors.
- `tests/coach.test.ts` covers consent withdrawal, clearing memory and omitting goal, memory and workout details when personalisation is disabled. The phone test confirmed no provider request without consent, a simulated label with consent, and a local answer when paused.
- The configured Llama 3.3 70B FP8 Fast model is listed in [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) outside the paid-only list at review time. Availability, quota and an actual answer still need hosted verification. Keep Free and enforce caps.

## Private beta setup

1. Keep the hosted environment limited to the deployment branch. Preserve the Cloudflare account and token secrets, BETA_EMAILS and OWNER_EMAILS. Retire both Access permissions. Keep Pages Edit and D1 Edit. AI Gateway Read supports evidence checks.
2. Confirm the exact HTTPS origin of the empty Pages project in your own account before registering it. Creating the project requires approval. Cloudflare may append a suffix. Do not register an unowned hostname. Set hosted APP_URL to the assigned origin if it differs from the default. Setup checks the expected origin before D1 writes. It cannot inspect Google's client registration.
3. Follow [Google's web client setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid). Use External, Testing and Web application with the exact JavaScript origin and no path. Add testers as needed. Keep server allowlists. Save only the public client ID as the hosted variable GOOGLE_CLIENT_ID. Skip billing and trials. Stop if payment is required.
4. Rehearse the private workflow. A missing client ID must block publication. The [Pages API](https://developers.cloudflare.com/api/pages/methods/edit/) documents deployment_configs for preview and production with fail_open. Verify both values are false on Cloudflare before upload and check again after deployment.
5. Require separate approval to publish. Check an invited and uninvited account, preview URLs and logout. Use a synthetic question with consent, then match the reply reference in AI Gateway before claiming live verification. No paid requests.

Remote CI, the hosted rehearsal, actual Pages settings and live sign-in and AI results must be tracked separately from these local results.

## Private rehearsal

[Run 50868127065](https://github.com/hirenmp10/aura-up/actions/runs/50868127065) used the b5c9e8d tree. Build and runtime preflight passed. The private job confirmed two invited identities, one owner and read access to Pages, D1 and AI Gateway. It stopped at the missing hosted variable GOOGLE_CLIENT_ID. There was no existing Pages project or Coach database. No resource was created and the proposed hostname remains unconfirmed. The next commit only changes tests and this report.

[Setup run 50868006427](https://github.com/hirenmp10/aura-up/actions/runs/50868006427) passed on Linux. One Windows test exceeded five seconds for seven separate Bash invocations. Each marker now gets an independent test with its own timeout. The integration workflow remains manual.
