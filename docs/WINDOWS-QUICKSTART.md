# Windows review without changing the main checkout

## Review the GitHub branch

With Git, Node 22 or 24 and repository access, start from a separate checkout in PowerShell. Use a new destination folder and stop if a command fails.

~~~powershell
Set-Location $HOME
git clone --branch development/ai-coach-latest --single-branch https://github.com/hirenmp10/aura-up.git AuraUp-review
if ($LASTEXITCODE -ne 0) { throw 'Clone failed' }
Set-Location .\AuraUp-review
if ($env:VITE_SUPABASE_URL -or $env:VITE_SUPABASE_ANON_KEY) { throw 'Use a review shell without hosted configuration' }
npm.cmd ci
npm.cmd test
npm.cmd run coach:eval
npm.cmd run coach:simulate
npm.cmd run build
npm.cmd run dev -- --host 127.0.0.1 --port 5192 --strictPort
~~~

Use guest mode at http://127.0.0.1:5192. Press Ctrl+C to stop. The sprint patches are already included in the development branch. Skip the archive and rollback instructions when using this checkout.

## Review from the original Sprint 02 ZIP

Use Windows PowerShell with Git and a current Node 22 or 24 release. These steps assume the ZIP is in Downloads. They create a separate review worktree. No deployment, sign-in, provider key or existing guest data is needed. The commands were reviewed in Linux. PowerShell was unavailable for execution.

~~~powershell
$repo = Join-Path $HOME 'Projects\FitnessApp'
$bundle = Join-Path $env:USERPROFILE 'Downloads\AuraUp-02-review'
$review = Join-Path (Split-Path $repo) 'FitnessApp-Sprint02'
Expand-Archive -LiteralPath "$env:USERPROFILE\Downloads\AuraUp-AI-Sprint-02.zip" -DestinationPath $bundle
Set-Location $repo
$base = '06dcc5465ea568afde296112e60c7880fa436297'
$tree = git rev-parse "$base^{tree}"
if ($LASTEXITCODE -ne 0 -or $tree -ne 'c40ffea03badeb235ce1e1f02be846f308dd730b') { throw 'Starting tree missing or different. Stop here.' }
git worktree add --detach $review $base
if ($LASTEXITCODE -ne 0) { throw 'Could not create a separate review checkout' }
Set-Location $review
$patch = Join-Path $bundle 'AuraUp-AI-Sprint-02.patch'
git apply --check $patch
if ($LASTEXITCODE -ne 0) { throw 'Patch does not match this checkout' }
git apply $patch
if ($LASTEXITCODE -ne 0) { throw 'Patch failed' }
git status --short
if ($env:VITE_SUPABASE_URL -or $env:VITE_SUPABASE_ANON_KEY) { throw "Use a review shell without hosted configuration" }
npm.cmd ci
npm.cmd test
npm.cmd run coach:eval
npm.cmd run coach:simulate
npm.cmd run coach:report
npm.cmd run coach:cost
npm.cmd run build
.\scripts\diagnose-coach.ps1 -Port 5192
npm.cmd run dev -- --host 127.0.0.1 --port 5192 --strictPort
~~~

Check each command succeeds before continuing. A warning for an inactive local server is expected before launch. Keep execution policy intact. If it blocks the diagnostic, inspect the file manually. Use an isolated browser profile at http://127.0.0.1:5192 with no demo history. Keep the checkout free of environment files and remove any inherited VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY from the review shell before building or serving. Never copy service credentials into frontend variables.

Try Profile → Resistance Tube, 15 lb, Handles. Ask “I only have a 15 lb resistance tube without a door anchor and I have 25 minutes.” Inspect the preview, then decline or confirm. Complete a workout, rate a movement and open Coach. No external answer is expected in guest mode.

For browser automation after a guest build, install the pinned browser with the official Playwright installer and run node scripts/check-sprint.mjs and node scripts/check-sprint.mjs --simulated. The second replaces the gateway in the isolated browser. Keep port 4189 free.

## Rollback

Stop the server with Ctrl+C. Keep any edits you made separately. The original project and its data were never modified by applying the patch to the detached worktree. Reverse only after checking the working directory and ensuring no wanted edits would be lost.

~~~powershell
Set-Location $review
git apply --reverse --check $patch
if ($LASTEXITCODE -ne 0) { throw 'Review changed files first' }
git apply --reverse $patch
git status --short
Set-Location $repo
~~~

Leave the review folder in place if it has any new files. No reset or clean command is needed. Use Incremental.patch only on an exact copy of Sprint 01 (tree fb56ea363d2f464daf653f907a09374bed195310). Never apply both patches to the same checkout. The source directory is a review copy of changed files only.
