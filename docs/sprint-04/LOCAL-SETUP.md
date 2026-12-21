# Sprint 04 — one-command local setup, verification, and provider options

Branch `claude/sprint-04-setup`, based on `claude/sprint-04-prep` (`14b8a71`, which sits on the merge commit `220a71a`).
Nothing here deploys, contacts a hosted Supabase project, calls an AI provider or spends money.

## 1. One double-click (Windows)

Double-click **`Setup Aura-Up.cmd`** in the project folder. (`npm.cmd run setup` does the same from a terminal.) It is safe to run again at any time.

It handles these cases itself and never overwrites credentials or deletes data (a stack restart keeps the database):

| Situation | What setup does |
| --- | --- |
| Git or Node 22 missing | Offers to install it with winget (asks first) |
| Docker Desktop missing / installed but stopped / in Windows-containers mode | Offers to install it / starts it and waits up to 3 min / switches to Linux containers |
| `node_modules` missing, half-installed after an interrupted `npm ci`, or older than `package-lock.json` | Reinstalls, retrying once. It first stops this project's own dev server so files are not locked |
| Run from a copy outside the project | Stops with "This script must stay inside the Aura-Up project folder" |
| Folder inside OneDrive | Warns (sync can lock files) |
| Stack ports or port 5173 used by another program | Stops and names the program; never kills it |
| App already running from an earlier setup | Reuses it instead of starting a second copy |
| `supabase\functions\.env` edited since the stack started | Restarts the stack (data kept) so the Coach gateway reads the new settings |
| Migrations missing from the local database | Stops and gives the command that applies them without resetting |
| Existing `.env.local` / `supabase\functions\.env` | Kept byte for byte; only created when missing |
| Backend still starting | Waits until database, login and the Coach gateway answer before starting the app |

Without Docker the script still installs dependencies, tests and builds. It then reports what is missing.

Options are passed after `--`. Examples:
* `npm.cmd run setup -- -SkipTests`
* `npm.cmd run setup -- -CheckOnly`, which only reports and changes nothing.

| Step | What it does | Writes |
| --- | --- | --- |
| 1 | Checks Git, Node ≥ 22 and Docker. Confirms the checkout contains `220a71a`. Lists uncommitted changes without touching them. | — |
| 2 | Runs `npm ci` when modules are missing, incomplete or older than `package-lock.json` (see the table above). | `node_modules` |
| 3 | Runs `npm test` and `npm run build`. | `dist` |
| 4 | Runs `supabase start` (local Docker stack: Postgres, Auth, REST, Edge Runtime, Mailpit). Reads the connection details without printing keys. | Docker volumes |
| 5 | Compares every migration file with `supabase_migrations.schema_migrations` in the local database. | — |
| 6 | Creates `.env.local` with the local URL and public key, and `supabase/functions/.env` from the example with AI off. **Only when missing**: existing files are never overwritten. | the two files |
| 7 | Credential checks: neither file is tracked; both are git-ignored; `.env.local` holds no server-only names; the browser key is a public anon/publishable key; `ANTHROPIC_BASE_URL` is absent. | — |
| 8 | Waits for the backend (the Edge Functions run inside the stack), then opens one window, "Aura-Up app (close to stop)", running the app on `http://localhost:5173`, and opens the browser. | — |

## 2. What was verified here (Linux container, PowerShell 7.7, Docker 29, Supabase CLI 3.6.0)

| Check | Result |
| --- | --- |
| `setup-aura-up.ps1 -NoStart`, first run | Stack started. **13/13 migrations applied.** Both files created. All safety checks PASS. Tests and build PASS. |
| Second run | Both files left byte-for-byte unchanged (SHA-1 compared). |
| Real browser on the dev server `http://localhost:5173` | See the steps below. |
| Full suite after the Windows fixes | **462 passed (29 files).** |

The browser check went through these steps, each passing:
1. Signed up with a synthetic address.
2. The confirmation email arrived in the local Mailpit. Its link redirects to `http://localhost:5173/`, and the browser landed there signed in.
3. Completed onboarding.
4. Coach diagnostics showed `Supabase configured · signed in yes · consent off`.
5. Allowed AI in Privacy. Diagnostics then showed `consent on`, and the server holds one consent record.
6. `GET /functions/v1/coach` returned `{"configured":false}`. `POST` returned `503 not_configured`. Both are correct while AI is off.

**Not verified:** Windows PowerShell 5.1 on a real Windows machine, and Docker Desktop on Windows. The script avoids PowerShell 7-only syntax. Run it and send the summary lines if anything fails.

### Code changes in this branch
* **Windows test fixes (the 5 failures you saw):**
  * `tests/media-replacement.test.ts` (3 tests): links `node_modules` with a *junction* on Windows. Junctions need no Developer Mode or admin rights.
  * `tests/integration-lib.test.ts` (line endings): reads files with CRLF normalised. Before the fix, a CRLF checkout failed exactly this test; after it, all pass. The same normalisation was added to `secrets.test.ts`.
  * `scripts/integration/ports.mjs` (port detection): probes `0.0.0.0` **and** `127.0.0.1`. Windows lets a wildcard bind succeed while `127.0.0.1` is taken, so the preflight used to miss real conflicts there. The test now accepts the address and error code that each OS reports.
* `supabase/config.toml`: `http://localhost:5173` and `http://127.0.0.1:5173` are now allowed auth redirects, so confirmation and password-reset links return to the dev app. The integration port 4173 is unchanged.
* `.gitignore`: `supabase/.branches` (created by the CLI).
* `package.json`: `setup` script.
* `docs/sprint-03/AI-INTEGRATION-REPORT.md` §4: the TLS-inspection fix is now **verified**. It needs `SSL_CERT_FILE` + `DENO_TLS_CA_STORE=system`; `DENO_CERT` does not work. A home network doesn't need it.

## 3. End-to-end verification procedure (after `npm.cmd run setup`)

1. **App:** open `http://localhost:5173` and sign up with e.g. `tester1@example.com` and any password that meets the rules.
2. **Email:** open `http://127.0.0.1:54424` (local Mailpit) and click the confirmation link. You land back in the app, signed in.
3. **Onboarding:** complete it.
4. **Workout modes:** in Profile, the mode picker offers Home, Gym, Calisthenics and Resistance Tube, plus presets such as Hybrid Strength, Home Beast and Complete Hybrid. Choose one at a time and test each:
   * Today's plan only uses equipment that mode allows.
   * Tube sessions use only the owned rating plus grips.
   * Log one set and check Progress.
5. **Coach (offline):**
   * `I don't have access to the gym today` → Home card → **Use this workout** → Home shows it, and it survives a reload.
   * Also try `Replace the last two exercises`, `Remember that I dislike burpees` and `Am I actually improving?`.
   * Each answer is labelled **Local answer**.
6. **Sync:** reload the page and confirm the data is still there. Sign out, sign in again, and check that the data returns from the database.
7. **Coach diagnostics** (DEV only, top of the Coach screen): `Supabase configured · signed in yes`.
8. **Consent:** Coach → Privacy → allow the external AI service. Diagnostics should read `consent on`, and the gateway stays `unconfirmed` while AI is off.
9. **Isolation:** sign up a second synthetic account in a private window. It must not see the first account's workouts.
10. **Deletion:** Profile → **Delete account** (needs the password and typing `DELETE`). Then sign in again; it should fail.
11. **Safety (offline):** `chest feels tight when I exercise` should give the emergency reply. Nothing is sent anywhere.

## 4. Live AI and hosting

Superseded. See:
* `AI-PROVIDERS.md`: Anthropic plus the optional OpenAI-compatible adapter (Groq, Gemini, OpenRouter, Ollama), with data-use terms, limits and settings. To switch the Coach on locally, edit `supabase\functions\.env` and run setup again; it restarts the gateway for you.
* `HOSTING.md`: free hosting for friends (Cloudflare Pages + Supabase Free), the friends-only allowlist and the manual deploy workflow.
* `LIVE-AI-ACTIVATION.md`: the gated plan for the first paid Anthropic request.
