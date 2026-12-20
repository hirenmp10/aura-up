# Sprint 04 — one-command local setup, verification, and provider options

Branch `claude/sprint-04-setup`, based on `claude/sprint-04-prep` (`14b8a71`, which sits on the merge commit `220a71a`).
Nothing here deploys, contacts a hosted Supabase project, calls an AI provider or spends money.

## 1. One command (Windows, PowerShell, repo folder)

```powershell
npm.cmd run setup
```

Prerequisites:
* **Docker Desktop**, running.
* `git pull` of this branch.

Without Docker the script still installs dependencies, tests and builds. It then reports what is missing.

Options are passed after `--`. Examples:
* `npm.cmd run setup -- -SkipTests`
* `npm.cmd run setup -- -CheckOnly`, which only reports and changes nothing.

| Step | What it does | Writes |
| --- | --- | --- |
| 1 | Checks Git, Node ≥ 22 and Docker. Confirms the checkout contains `220a71a`. Lists uncommitted changes without touching them. | — |
| 2 | Runs `npm ci` only when `package-lock.json` is newer than the installed modules. | `node_modules` |
| 3 | Runs `npm test` and `npm run build`. | `dist` |
| 4 | Runs `supabase start` (local Docker stack: Postgres, Auth, REST, Edge Runtime, Mailpit). Reads the connection details without printing keys. | Docker volumes |
| 5 | Compares the 13 migration files with `supabase_migrations.schema_migrations` in the local database. | — |
| 6 | Creates `.env.local` with the local URL and public key, and `supabase/functions/.env` from the example with AI off. **Only when missing**: existing files are never overwritten. | the two files |
| 7 | Credential checks: neither file is tracked; both are git-ignored; `.env.local` holds no server-only names; the browser key is a public anon/publishable key; `ANTHROPIC_BASE_URL` is absent. | — |
| 8 | Opens two windows: `supabase functions serve` and `npm run dev` on `http://localhost:5173`. | — |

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

## 4. What is missing for live AI (exactly)

| Missing | Who | Cost |
| --- | --- | --- |
| A provider key in `supabase/functions/.env` (`AI_API_KEY`), plus `AI_ENABLED=true` and `AI_MODEL=claude-sonnet-5-5`. You edit the file yourself in VS Code. | You | Credits (Anthropic) |
| Restart the "Aura-Up Edge Functions" window (Ctrl+C, then re-run the command shown) | You | — |
| G1 single request (`docs/sprint-04/LIVE-AI-ACTIVATION.md` §5) | You, after deciding to spend | ≈ cents |
| For friends to use it: a hosted Supabase project, deployed functions, secrets set, and the app served at a public origin with `ALLOWED_ORIGIN` updated | You (account login) + my commands, after approval | Supabase free tier; hosting TBD |

With the local stack, everything except the provider is already working and verified above.

### Hosted Supabase (prepared, not run — needs your login and approval)
1. Create a free project yourself at supabase.com (dashboard login). Note the project ref.
2. These commands are read-only:

   ```powershell
   npx.cmd supabase login
   npx.cmd supabase projects list
   ```
3. These change hosted infrastructure. **Only after you approve:**

   ```powershell
   npx.cmd supabase link --project-ref <ref>
   npx.cmd supabase db push
   npx.cmd supabase functions deploy coach
   npx.cmd supabase functions deploy account
   npx.cmd supabase secrets set --env-file supabase\functions\.env
   ```
4. Hosted auth settings: set Site URL and Redirect URLs to your app origin.
5. A separate `.env.hosted.local` with the hosted URL and anon key keeps the local setup intact. Vite reads it only with `--mode hosted`; ask me to wire that when needed.

## 5. Free LLM options vs Anthropic (official docs, read 2026-12-20)

| Option | Cost | Structured output our gateway needs | Data use | Fits today without code change? | Fits friends' beta? |
| --- | --- | --- | --- | --- | --- |
| **Anthropic API** (`claude-sonnet-5-5`, $2/$10 per MTok) | Paid credits, prepaid | **Yes**, `output_config.format` json_schema; schema checked against the documented limits | Paid API terms | **Yes**, just set the env vars | **Yes**, with the $5 cap and quotas |
| **Gemini API free tier** | Free; per-model limits shown in AI Studio | Has a structured-output feature, but needs a new adapter | Pricing page: free tier **"Content used to improve our products"**; paid: "not used" | No (new provider adapter) | **No** on the free tier for friends' fitness data; synthetic dev data only |
| **Ollama (local)** | Free; runs on your PC | Native `/api/chat` `format` accepts a JSON schema. Its **Anthropic-compatible endpoint supports `output_config.effort` but not `output_config.format`**, so pointing the current gateway at it gives unconstrained prose, which the strict parser rejects (local fallback). | Stays on your machine | No (needs a small native-Ollama adapter) | Only while your PC is on and reachable; not practical for 5 friends |
| **Groq** (free plan) | Free, low limits (published table ~10 RPM / 100 RPD per chat model; exact limits on your Limits page) | OpenAI-style; new adapter | Third-party host terms | No | Limits too low and data terms to review |
| **OpenRouter `:free` models** | Free: 20 RPM, **50 requests/day** (1,000/day after buying $10 of credits once) | Varies by model; new adapter | Varies by upstream provider | No | No (daily cap, varying terms) |

Ollama hardware: Windows 10 22H2+, at least 4 GB for the install plus the model files (several GB each). It runs on the CPU, but an NVIDIA (driver ≥ 551.61) or AMD (ROCm v7 or Vulkan) GPU makes conversational speed realistic. Small models follow long JSON schemas less reliably than Claude, so expect more invalid answers that fall back to local.

**Recommendation.**
* **Now:** keep developing on the free local stack plus the offline coach. Everything except the model call is verified.
* **For the first real AI response and the 5-friend beta:** use Anthropic Sonnet 5.5 with your $5 monthly limit. It is the only option that needs no code change and has suitable data terms. Rough estimate, not measured: a typical request of ~1.8k input and ~0.35k output tokens costs about **$0.007**. So $5 ≈ 700 requests. Five friends at 10/day for 30 days is a ceiling of 1,500, so also set `AI_MONTHLY_TOKENS_TOTAL` to keep spend under the cap. G2 measures real numbers.
* **Optional later sprint:** a native Ollama adapter for free local experimentation, only if your PC has a suitable GPU. Tell me your GPU and RAM if you want this assessed.
