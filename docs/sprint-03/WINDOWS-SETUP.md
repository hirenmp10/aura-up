# Windows setup — after the Sprint 03 merge

For `C:\Users\Hiren M P\Projects\FitnessApp` (paths with spaces are fine; keep the quotes). Every command was checked in this sprint, but on Linux: the npm and Node commands with Node 22, and `scripts/diagnose-coach.ps1` with PowerShell 7.7.1 on Linux. **Windows PowerShell 5.1 on a real Windows machine has not been run.** Report any line that fails, with the command and error category only.

## 1. Prerequisites

| Tool | Needed for | Check |
| --- | --- | --- |
| Git for Windows | checkout | `git --version` |
| Node 22 LTS (or 24) with npm | everything | `node --version` |
| Docker Desktop (WSL 2 backend) | `npm run integration` only | `docker info` |
| Deno 2 (optional) | `scripts/diagnostics/*.ts` | `deno --version` |

The Supabase CLI and Playwright come from `npm ci`; you do not install them globally.

## 2. Get the merged code

Sprint 03 was merged into `development/ai-coach-latest` as merge commit `220a71a` (PR #5). That branch now holds Sprints 01–03. `main` was not changed. You no longer need the patches or ZIPs.

**A. Your existing checkout.** Do this only if `git status` shows no uncommitted work:

```powershell
Set-Location "$HOME\Projects\FitnessApp"
git status
git fetch origin development/ai-coach-latest
git switch development/ai-coach-latest
git merge --ff-only origin/development/ai-coach-latest
git log -1 --format=%h
```

The last line should print `220a71a` or a later commit. If `--ff-only` refuses, you have local commits on that branch: stop and use B.

**B. A separate, clean clone**, which leaves your normal folder untouched:

```powershell
Set-Location "$HOME\Projects"
git clone --branch development/ai-coach-latest --single-branch https://github.com/hirenmp10/aura-up.git FitnessApp-dev
Set-Location .\FitnessApp-dev
```

## 2a. One command (Sprint 04)

`npm.cmd run setup` does steps 3–7 below, and also starts a local Supabase stack in Docker, so sign-in, sync and Coach consent work locally. See `docs/sprint-04/LOCAL-SETUP.md`. The manual steps below still work.

## 3. Install and verify (no network services, no keys)

```powershell
if ($env:VITE_SUPABASE_URL -or $env:VITE_SUPABASE_ANON_KEY) { throw 'Use a shell without hosted configuration for this check' }
npm.cmd ci
npm.cmd test
npm.cmd run coach:eval
npm.cmd run coach:heldout
npm.cmd run coach:heldout -- evaluation/review-100.jsonl
npm.cmd run coach:simulate
npm.cmd run build
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\diagnose-coach.ps1 -Port 5173
```

Expected: 462 tests passed (29 files; the Sprint 04 branch fixes the 5 Windows-only failures), `528 executed 0 failed`, held-out `40/40` for both scores, the review set `95/117` deterministic and `116/117` simulated (that command exits with code 1 because the 22 known phrasing gaps are counted as failures; this is expected), the simulation line ending `"invalid":0,"failures":[]`, and a build with no errors. The diagnostic only reads files; it never prints values from `.env` files. `-ExecutionPolicy Bypass` applies to that single process. If your policy forbids it, read the script and skip it.

## 4. Run the app

```powershell
npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Open http://127.0.0.1:5173, choose guest mode and try the Coach:

* `I don't have access to the gym today` gives a Home card. Tap **Use this workout**, open Home, then reload.
* `Give me Beast Mode at home`, `Replace the last two exercises`, `Remember that I dislike burpees`, `Am I actually improving?`

Each answer is labelled **Local answer**. In dev builds, *Coach diagnostics* at the top of the Coach screen shows the route and timing.

## 5. Browser checks

```powershell
npx.cmd playwright install chromium
npm.cmd run build
node scripts/check-sprint.mjs
node scripts/check-sprint.mjs --simulated
```

If the Playwright download is blocked on your network, point the scripts at an installed Chrome instead: `$env:CHROMIUM = 'C:\Program Files\Google\Chrome\Application\chrome.exe'`. For the integration suite, use `$env:IT_CHROMIUM_PATH` with the same path. Screenshots: set `$env:SCREENSHOTS = "$PWD\shots"` first.

## 6. Local Supabase and the integration suite (optional)

```powershell
npm.cmd run integration:preflight
npm.cmd run integration
```

This needs Docker Desktop running and about 3 GB of images. It uses a local stand-in for the AI provider and never calls Anthropic.

## 7. Connecting a real AI provider (Sprint 04 — only when you decide to)

Follow `docs/sprint-04/LIVE-AI-ACTIVATION.md`. In short:

1. Create the accounts and limits in its §2 yourself: a Supabase **test** project, an Anthropic Console account, credits, a spend limit and an API key.
2. `Copy-Item supabase\functions\.env.example supabase\functions\.env`. Open it in VS Code and fill it in. The API key goes **only** in this file, which git ignores. It never goes in `.env.local`, a `VITE_` variable, a chat, a terminal command or a commit.
3. Hosted: `npx.cmd supabase secrets set --env-file supabase\functions\.env`. Local: `npx.cmd supabase functions serve --env-file supabase\functions\.env`.
4. `git status` must not list `supabase\functions\.env`.
5. Send **one** test message only after you have decided to spend credits. Follow its §5.

### Corporate or school network: `UnknownIssuer`

If the function log says `invalid peer certificate: UnknownIssuer`, your network inspects TLS. Do **not** disable verification. Run `deno run --allow-net --allow-env scripts/diagnostics/tls-check.ts`, ask your network administrator for the CA bundle, and follow *Certificate trust* in `AI-INTEGRATION-REPORT.md` §4.

## 8. Rollback

* Code: `git switch` back to whatever branch you were on, or delete the `FitnessApp-dev` folder from option B.
* Live AI: set `AI_ENABLED=false` (`npx.cmd supabase secrets set AI_ENABLED=false`), or revoke the key in the Anthropic Console. The Coach falls back to local answers immediately.
* Your browser data and `main` are not touched by any of these steps.
