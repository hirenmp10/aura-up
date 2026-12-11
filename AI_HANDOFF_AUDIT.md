# AuraUp / FitnessApp: full audit and handoff for another AI assistant

Written 12 Dec 2026 for ChatGPT Codex, Gemini or any other assistant taking over. Everything here was checked against the repository
and CI logs at commit `bacacef` unless it says "from notes" (earlier phases I could not re-read line by line).
Read `PROJECT_HANDOVER.md` and `FEATURE_STATUS.md` in this folder as well: they are the detailed, living records.

## 1. Project at a glance

- **What:** a premium, mobile-first fitness app. Repo name on GitHub: `hirenmp10/aura-up` (private). Local folder: `C:\Users\Hiren M P\Projects\FitnessApp` (Windows 11, PowerShell and Git Bash).
- **Stack:** React 19, TypeScript 7 (`npx tsc --noEmit`), Vite 8, Tailwind 4, zustand (persisted), react-router 7, Supabase JS, vitest 5 (node env), Playwright 1.66.0 (pinned), Supabase CLI 3.6.0 (pinned, run as `npx --no-install supabase`), Node 22.12.0 in CI on `ubuntu-24.04`.
- **State:** `main` at `bacacef`, working tree clean, 13 commits, 212 tracked files. 343 unit tests pass in 22 files. Type check, build and media check pass.
- **Dev preview:** `npm run dev` on port 5173 (kept running during the session). Do not stop it unless the user asks.
- **Commands (package.json):** `dev`, `build` (type check then vite build), `preview`, `test` (vitest run), `media`, `integration`, `integration:preflight`, `fetch-model`.

## 2. Layout

- `src/`: `App.tsx`, `auth`, `components`, `data` (exercises etc.), `engine` (training engine), `nutrition`, `pages`, `services` (`ai.ts`, `aiGateway.ts`, `coachActions.ts`, `coachContext.ts`, `exerciseMedia.ts`, `foodProviders.ts`, `guestImport.ts`, `owner.ts`, `photos.ts`, `privacy.ts`, `storage.ts`, `supabase.ts`, `sync/`), `store`, `vision` (pose), `sw.js`.
- `supabase/migrations/`: 11 files, `20261211000001_schema` through `20261211000011_ai_request_cancel`.
- `supabase/functions/`: `coach/index.ts`, `account/index.ts`, `_shared/{gateway,protocol,safety,anthropic,account}.ts`. The shared files are pure and tested with vitest (Node), but run under Deno in Supabase.
- `supabase/config.toml`: project id `fitnessapp-integration`; api 54421, db 54422, shadow 54420; `[local_smtp]` ports 54424/54425/54426 (CLI 3.6.0 rejects `[inbucket]`); `[edge_runtime] policy = "oneshot"`; `verify_jwt = false` for both functions (they check the token themselves).
- `integration/`: `01-auth-and-sync`, `02-functions-and-deletion`, `03-coach-cancellation`, `04-hold-diagnostics` (not wired), `helpers.mjs`, `provider-stub.mjs`.
- `scripts/integration/{run.mjs,lib.mjs}`: the orchestrator. `vitest.integration.config.ts` (`fileParallelism:false`, `bail:1`, `integration/**/*.itest.mjs`).
- `.github/workflows/integration.yml`: manual only (`workflow_dispatch`), no secrets, uploads only redacted logs and a summary.
- `tests/`: 25 files (unit tests, in-memory Postgres via PGlite, gateway tests with mock providers).
- `.env.example`: only `VITE_SUPABASE_URL` and the public anon key. Never put a service or secret key in a `VITE_` variable.

## 3. Features (from notes, built over phases 1-8 and follow-ups)

Workouts and a training engine (59 exercises, set grouping, live trainer), nutrition and recovery, pose detection (model fetched with the user's approval via `npm run fetch-model`), offline-first sync with row-level security, guest mode and guest import, a Coach screen with consent, safety screening and usage limits, server-side account deletion, reminders, privacy controls.

Honest status:
- **Exercise videos: none.** `npm run media` reports 59 exercises, 0 with playable video. The app shows written steps. No video links were fabricated; do not add any.
- **No real AI provider has ever been connected or tested.** AI is off unless server env sets `AI_ENABLED=true`, `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`. Do not claim live AI works.
- **No hosted Supabase project** has been used or modified.

## 4. Edge Function behaviour (`coach`)

Order in `handle` (gateway.ts): method check, authenticate (401), GET returns `{configured}`, 503 `not_configured` without config, body size and JSON parse (413/400), **cancel branch** (new), request validation (400), consent (403 `no_consent`), safety screen (fixed answers for unsafe topics, no model call), usage reservation, optional `markRequest`, provider call with a deadline, response validation, token accounting.
Env: `AI_TIMEOUT_MS` (default 30000, max 60000), `AI_RETRIES` (default 1, max 2), `AI_CANCEL_POLL_MS` (default 1000, min 100, max 10000), per-minute, per-day and token limits.
`account` deletion needs a token, `confirm:'DELETE'` and the password. Never test deletion against real accounts.

## 5. Real-stack integration check

Run with `npm run integration` (needs Docker, Supabase CLI, Chromium; this machine has none, so CI is the only place it runs) or the GitHub workflow "Integration (real Supabase stack)".

Stages: 1 prerequisites; 2 start clean stack; 3 read connection details from `supabase status -o env`; 4 migrations (read from `supabase_migrations.schema_migrations` via `docker exec supabase_db_fitnessapp-integration psql`); 5 build and serve the app on 4173; 6 serve real functions without a provider (ready when both return their own 401); 7 auth, sync, Coach without a provider (Playwright); 8 restart functions with the provider stub; 9 consent, isolation, account deletion; 10 Coach Stop.

Design notes:
- Provider stub (`integration/provider-stub.mjs`): modes `hold` and `answer`, counters `received/aborted/answered/expired`, event `wait(name, n, ms)`. The Anthropic SDK honours `ANTHROPIC_BASE_URL`. Stub host for the function container: the docker network gateway on Linux, else `host.docker.internal` (`IT_STUB_HOST` overrides). Stub port 54430.
- Secrets are redacted (`createRedactor`); only redacted logs go to artifacts. Always `supabase stop --no-backup` at the end.
- The greeting selector must be anchored (`GREETING = /^Good (morning|afternoon|evening)\b/i`) because an exercise is named "Bodyweight Good Morning".

### CI run history

| Run | Commit | Result |
|---|---|---|
| #1 | `a5257da` | Failed, stage 2: `[inbucket]` unsupported, now `[local_smtp]` |
| #2 | `264f28c` | Failed, stage 4: migration parser wrong, now reads the DB history table |
| #3 | `afc5082` | Failed, stage 7: Playwright strict-mode on greeting text |
| #4 | `81940e6` | Passed, 9 stages, 2m 40s |
| #5 | `bbbbc71` | Failed, new Stop stage: provider connection never closed |
| #6 | `4868b9f` | Failed (diagnostic): UI left loading in 47 ms, provider closed at ~30 s |
| #7 | `425cfd8` | **Passed, 10 stages, 2m 54s.** Last fully green run |
| #8 | `983c6a6` | Failed: explicit cancel route, platform 500 while a request was held |
| #9 | `d054ae4` | Failed (diagnostic, sequential probes, inconclusive) |
| #10 | `2b8eee7` | Diagnostic stage passed, Stop stage failed; pinned down the cause |

URLs: `https://github.com/hirenmp10/aura-up/actions/runs/<id>`; ids 48847557501, 48848091808, 48848681274, 48850038650, 48851964089, 48854514757, 48855528504, 48857410346, 48858260003, 48859790676.

## 6. The Coach Stop task: what is verified and what is not

**Verified (run #7):** Stop ends the loading state in about 50 ms and shows "Stopped."; nothing is saved late; the next message gets a normal answer saved once as an AI answer; the provider call closes at the function deadline (CI sets `AI_TIMEOUT_MS=6000`, closure measured at 5,991 ms).

**Implemented, NOT verified end to end (commit `983c6a6`):** an explicit cancel path.
- Migration 11 `ai_requests (user_id, request_id, created_at, cancelled_at)`, server-only (RLS on, no grants to anon/authenticated, execute only to service_role). Functions `ai_begin_request`, `ai_cancel_request` (idempotent; creates the row if Stop arrives first; max 120 new ids per user per minute), `ai_request_cancelled`. `ai_purge_expired` re-created keeping migration 8's `sync_deletions` line and adding a one-day purge. No question or answer text is stored.
- Protocol: optional `requestId` (UUID) on questions; cancel message exactly `{version:1, cancel:<uuid>}`, always answered `200 {cancelled:true}`, needs a valid login, no consent or quota.
- Gateway: Stop-before-start returns 499 `cancelled` and releases the held tokens; during the provider call a poller checks the flag every `cancelPollMs` and aborts through the existing abort path; check errors are ignored (deadline still applies); poller stops with the call. Cancelled calls keep their reserved tokens, as before.
- Browser: `src/services/aiGateway.ts` sends a UUID with each question and fires `stopRequest(requestId)` (best effort, not awaited) on abort.
- Tests: `tests/ai-stop.test.ts` (protocol, gateway with fakes, in-memory SQL, browser client).

**Why unverified (runs #8-#10, the key finding):** on the local stack (`supabase functions serve`, CLI 3.6.0, edge runtime 1.81.0, `policy="oneshot"`), the `coach` function serves **one request at a time**. While the stub held one request, every other request to `coach` waited until the 30 s deadline, regardless of account, session or method. Run #10 timings (ms since the hold signal): holder original-session GET, holder fresh-session GET, other-account GET, other-account cancel of the real id, holder cancel: all timed out at 8 s, stub still holding; provider connection closed at 29,998 / 29,999 ms (deadline, classified separately from cancellation); held request returned 504 at about 30.3 s. So the cancel request queues behind the call it should cancel. The browser-disconnect signal also does not reach the function (run #6).
Whether hosted Supabase behaves the same is unknown.

**State left behind:** stage 10 is back to the run-7 behaviour (6 s deadline, UI/no-late-reply/next-message assertions). `integration/04-hold-diagnostics.itest.mjs` is kept but not wired into `STAGE_NAMES`. The restored workflow has not been re-run since the cancel code and migration 11 were added (runs #8-#10 passed stages 1-9 with them).

## 7. Open items, in priority order

1. Verify immediate provider cancellation on hosted Supabase, or a runtime that serves concurrent requests (hosted Supabase project, `per_worker` policy experiment, or another host). Until then say "bounded by the function deadline", not "cancelled".
2. Optionally re-run the workflow once on `main` to confirm the restored stage 10 is green with migration 11 (ask the owner first).
3. Consider lowering the default `AI_TIMEOUT_MS` (for example 20 s) as a cheap mitigation.
4. GitHub warns the workflow's actions run on a deprecated Node 20 runtime; bump action versions when convenient.
5. Never-tested areas: hosted Supabase, a real AI answer, real email delivery.
6. Memory/notes folder for the Claude session is empty; nothing else to migrate.

## 8. Rules the owner set (keep following them)

- Use synthetic accounts and disposable data only. The workflow must work without hosted Supabase credentials or an AI provider key. Keep outbound AI calls disabled in tests; mock providers in automated tests only.
- Keep passwords, tokens and email action links out of logs and uploaded artifacts.
- No paid APIs, billing, deployment, real AI providers, or changes to remote databases. Do not request API keys.
- Never expose provider secrets through `VITE_` variables. Exclude `.env`, credentials and private data from git.
- Privileged account deletion runs server-side only; never test it on real accounts.
- Never bypass safety refusals. Never activate the camera automatically. No fake AI responses, fabricated health measurements or fake video links.
- Do not claim live AI works until a real provider has been configured and tested.
- Push and trigger remote workflows only when the owner asks, once per request, to `origin` = `https://github.com/hirenmp10/aura-up.git`, no force pushes. Ask before any extra CI run.
- Update the handover only after a green run, unless the owner instructs otherwise (they did for the run #10 outcome).
- Keep the port 5173 preview available. Commit messages in this repo ended with a `Co-Authored-By` trailer from the assistant that wrote them.

## 9. Practical tips and traps

- Edits were done with small Python replace scripts because the shell is Git Bash on Windows; git will warn "LF will be replaced by CRLF" (harmless).
- `npm test` includes tests that run the real migrations in PGlite; migration changes must keep `tests/*` passing (several tests replay every migration in order).
- `scripts/integration/lib.mjs` lists the expected migration versions; update it, and the "all eleven migrations" stage name in `run.mjs`, when you add a migration.
- Browser automation of GitHub Actions was done through the Claude browser pane (the user signs in themselves); `gh` CLI is not installed. Run status can be read by fetching the run page, logs via `https://github.com/hirenmp10/aura-up/commit/<sha>/checks/<jobId>/logs`.
- Supabase local gotchas found: `[inbucket]` is rejected by CLI 3.6.0; the function container reaches the host stub through the docker network gateway on Linux; `supabase status -o env` supplies connection values; functions need `--no-verify-jwt` locally.
- Do not stop processes you did not start (the 5173 dev server belongs to the user's preview).
