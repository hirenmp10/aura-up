# Windows setup — Sprint 03

For `C:\Users\Hiren M P\Projects\FitnessApp` (paths with spaces are fine; keep the quotes). Every command was checked in this sprint, but on Linux: the npm and Node commands with Node 22, and `scripts/diagnose-coach.ps1` with PowerShell 7.7.1 on Linux. **Windows PowerShell 5.1 on a real Windows machine has not been run.** Report any line that fails, with the command and error category only.

## 1. Prerequisites

| Tool | Needed for | Check |
| --- | --- | --- |
| Git for Windows | checkout | `git --version` |
| Node 22 LTS (or 24) with npm | everything | `node --version` |
| Docker Desktop (WSL 2 backend) | `npm run integration` only | `docker info` |
| Deno 2 (optional) | `scripts/diagnostics/*.ts` | `deno --version` |

The Supabase CLI and Playwright come from `npm ci`; you do not install them globally.

## 2. Get Sprint 03

Pick **one** of these.

**A. From the branch.** This works once the branch is pushed; it is local-only until you authorise a push.

```powershell
Set-Location "$HOME\Projects\FitnessApp"
git fetch origin claude/sprint-03
git switch claude/sprint-03
```

**B. From the patch, in a separate worktree** so your normal checkout is untouched:

```powershell
Set-Location "$HOME\Projects\FitnessApp"
git fetch origin development/ai-coach-latest
git worktree add --detach ..\FitnessApp-Sprint03 f696f5e4105bce42bf88567cd5b74b1a0cd1cf9c
Set-Location ..\FitnessApp-Sprint03
git apply --check "$HOME\Downloads\Claude-Sprint-03.patch"
if ($LASTEXITCODE) { throw 'Patch does not match f696f5e' }
git apply "$HOME\Downloads\Claude-Sprint-03.patch"
```

`Cumulative-AuraUp.patch` applies instead to the original base `06dcc54`. Never apply both to the same checkout.

## 3. Install and verify (no network services, no keys)

```powershell
if ($env:VITE_SUPABASE_URL -or $env:VITE_SUPABASE_ANON_KEY) { throw 'Use a shell without hosted configuration for this check' }
npm.cmd ci
npm.cmd test
npm.cmd run coach:eval
npm.cmd run coach:heldout
npm.cmd run coach:simulate
npm.cmd run build
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\diagnose-coach.ps1 -Port 5173
```

Expected: 432 tests passed, `528 executed 0 failed`, held-out `40/40` for both scores, the simulation line ending `"invalid":0,"failures":[]`, and a build with no errors. The diagnostic only reads files; it never prints values from `.env` files. `-ExecutionPolicy Bypass` applies to that single process. If your policy forbids it, read the script and skip it.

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

## 7. Connecting a real AI provider (when you decide to)

1. `Copy-Item supabase\functions\.env.example supabase\functions\.env`
2. Open `supabase\functions\.env` in an editor and fill in `AI_ENABLED=true`, `AI_MODEL` and `AI_API_KEY`. The key goes **only** in this file (local) or `supabase secrets set` (hosted). It never goes in `.env.local`, a `VITE_` variable, a chat or a commit. Git ignores the file. The diagnostic fails if it is ever tracked.
3. `npx.cmd supabase functions serve --env-file supabase\functions\.env`
4. Follow the authorised live check in `AI-INTEGRATION-REPORT.md` §6 before relying on it.

### Corporate or school network: `UnknownIssuer`

If the function log says `invalid peer certificate: UnknownIssuer`, your network inspects TLS. Do **not** disable verification. Run `deno run --allow-net --allow-env scripts/diagnostics/tls-check.ts`, ask your network administrator for the CA bundle, and follow *Certificate trust* in `AI-INTEGRATION-REPORT.md` §4.

## 8. Rollback

Option A: `git switch development/ai-coach-latest`. Option B: close the dev server and `git worktree remove ..\FitnessApp-Sprint03` once you have kept anything you need. Your main checkout and browser data were not touched.
