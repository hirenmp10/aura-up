# Sprint 10 — Google sign-in replaces Cloudflare Access (status: paused mid-sprint)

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

## Evidence (local)
- Unit/integration: 58 files, 857 tests pass; `tsc` (app + cloudflare) clean; actionlint clean.
- workerd runtime check (`scripts/cloudflare/runtime-check.mjs`): 28/28 pass.
- Browser e2e (`scripts/e2e/friends-site.mjs`, Pixel 7): 23/24 passed on the last full run; the two fixes for the
  remaining step (stand-in button inline style, wait condition after re-sign-in) are committed but not re-run.

## Not done (remaining)
- Re-run the browser e2e; push CI (Linux + Windows); `[dry-run private]` on deploy/hosted; open the PR.
- Confirm from Google's official docs that creating an OAuth client needs no billing (docs hosts are blocked by this
  session's network; not yet verified).
- AI Coach feature audit (Phase 3) and free-tier model re-check.

## Your checklist (when ready)
1. Google Cloud console: new project → OAuth consent screen (External, **Testing**, basic scopes) → add friends as
   test users → Credentials → OAuth client ID, type **Web**, authorised JavaScript origin `https://aura-up.pages.dev`.
2. GitHub → Settings → Environments → hosted → add **variable** `GOOGLE_CLIENT_ID` (it is public, not a secret).
3. Cloudflare API token: remove "Access: Apps and Policies · Edit" and "Access: Organizations, Identity Providers,
   and Groups · Edit". Keep Pages Edit, D1 Edit, AI Gateway Read.
4. Approve a real `[deploy private]` when you want it live.
