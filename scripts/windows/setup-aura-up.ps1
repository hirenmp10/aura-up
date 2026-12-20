<#
.SYNOPSIS
  Prepares Aura-Up on Windows for authenticated Coach testing against a LOCAL Supabase stack.

.DESCRIPTION
  Safe to re-run. It never:
    * overwrites .env.local or supabase\functions\.env if they already exist,
    * prints keys or reads AI_API_KEY's value,
    * contacts a hosted Supabase project or an AI provider,
    * commits, pushes, deploys or spends money.

  Steps: checks tools -> npm ci (when needed) -> tests and build (optional) -> starts the local Supabase
  stack in Docker -> verifies the 13 migrations -> creates the two local settings files when missing ->
  security checks -> optionally starts the Edge Functions and the app in their own windows.

.EXAMPLE
  npm.cmd run setup                      # everything, then start the app
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows\setup-aura-up.ps1 -SkipTests
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows\setup-aura-up.ps1 -CheckOnly
#>
param(
  [switch]$CheckOnly,   # report only: no installs, no Docker start, no file writes
  [switch]$SkipTests,
  [switch]$SkipBuild,
  [switch]$NoStart,     # prepare everything but do not open the functions/app windows
  [switch]$Reinstall    # run npm ci even if node_modules looks current
)

$ErrorActionPreference = 'Stop'
$script:failures = 0
$script:warnings = 0
$onWindows = ($env:OS -eq 'Windows_NT')
$npm = if ($onWindows) { 'npm.cmd' } else { 'npm' }
$npx = if ($onWindows) { 'npx.cmd' } else { 'npx' }
$utf8 = New-Object System.Text.UTF8Encoding($false)   # no BOM: Vite must read the first key name intact
$ProjectId = 'fitnessapp-integration'
$AppOrigin = 'http://localhost:5173'

function Say([string]$Level, [string]$Text) {
  switch ($Level) {
    'FAIL' { $script:failures++; Write-Host "[FAIL] $Text" -ForegroundColor Red }
    'WARN' { $script:warnings++; Write-Host "[WARN] $Text" -ForegroundColor Yellow }
    'PASS' { Write-Host "[PASS] $Text" -ForegroundColor Green }
    'STEP' { Write-Host ''; Write-Host "== $Text" -ForegroundColor Cyan }
    default { Write-Host "       $Text" }
  }
}
function Stop-Setup([string]$Why) { Say FAIL $Why; Write-Host ''; Write-Host 'Setup stopped. Nothing else was changed.' -ForegroundColor Red; exit 1 }
function Run([string]$Exe, [string[]]$Arguments) {
  # Output goes straight to the console, so the function returns only the exit code.
  & $Exe @Arguments | Out-Host
  return $LASTEXITCODE
}
function Capture([string]$Exe, [string[]]$Arguments) {
  $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { $out = & $Exe @Arguments 2>&1 | Out-String } finally { $ErrorActionPreference = $old }
  return @{ Code = $LASTEXITCODE; Out = $out }
}
function Read-EnvFile([string]$Path) {
  $map = @{}
  if (Test-Path -LiteralPath $Path) {
    foreach ($line in [System.IO.File]::ReadAllLines($Path)) {
      if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"?(.*?)"?\s*$') { $map[$Matches[1]] = $Matches[2] }
    }
  }
  return $map
}
function Test-PublicKey([string]$Key) {
  if ($Key.StartsWith('sb_publishable_')) { return $true }
  if ($Key.StartsWith('sb_secret_')) { return $false }
  $parts = $Key.Split('.')
  if ($parts.Count -ne 3) { return $false }
  try {
    $p = $parts[1].Replace('-', '+').Replace('_', '/')
    while ($p.Length % 4) { $p += '=' }
    $json = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($p)) | ConvertFrom-Json
    return ($json.role -eq 'anon')
  } catch { return $false }
}

# ---------------------------------------------------------------- 1. project and tools
Say STEP '1. Project and tools'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location -LiteralPath $root
if (-not (Test-Path -LiteralPath 'package.json') -or -not (Test-Path -LiteralPath 'supabase/config.toml')) { Stop-Setup "Run this from the Aura-Up repository (looked in $root)." }
Say PASS "Repository: $root"

foreach ($tool in @('git', 'node', $npm)) {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { Stop-Setup "$tool is not on PATH. Install it, open a new terminal and run this again." }
}
$nodeMajor = [int]((& node --version).TrimStart('v').Split('.')[0])
if ($nodeMajor -lt 22) { Stop-Setup "Node $nodeMajor found; Aura-Up needs Node 22 or 24 LTS." }
Say PASS "Node $(& node --version)"

$branch = (& git rev-parse --abbrev-ref HEAD).Trim()
$head = (& git rev-parse --short HEAD).Trim()
Say INFO "Branch $branch at $head"
& git merge-base --is-ancestor 220a71a HEAD 2>$null
if ($LASTEXITCODE -ne 0) { Say WARN 'This checkout does not contain the Sprint 03 merge (220a71a). Get development/ai-coach-latest first.' }
$dirty = (& git status --porcelain)
if ($dirty) { Say WARN "You have uncommitted changes. This script will not touch them:"; $dirty | Select-Object -First 10 | ForEach-Object { Say INFO $_ } }
else { Say PASS 'Working tree clean' }

$dockerOk = $false
if (Get-Command docker -ErrorAction SilentlyContinue) {
  $d = Capture 'docker' @('info', '--format', '{{.ServerVersion}}')
  if ($d.Code -eq 0) { $dockerOk = $true; Say PASS "Docker engine $($d.Out.Trim())" }
  else { Say WARN 'Docker is installed but not running. Start Docker Desktop, wait for "Engine running", then run this again.' }
} else { Say WARN 'Docker Desktop is not installed. It is needed for the local Supabase stack: https://docs.docker.com/desktop/setup/install/windows-install/' }

# ---------------------------------------------------------------- 2. dependencies
Say STEP '2. Dependencies'
$stamp = 'node_modules/.package-lock.json'
$needInstall = [bool]$Reinstall
if (-not (Test-Path -LiteralPath $stamp)) { $needInstall = $true }
elseif ((Get-Item -LiteralPath 'package-lock.json').LastWriteTimeUtc -gt (Get-Item -Force -LiteralPath $stamp).LastWriteTimeUtc) { $needInstall = $true }
if ($CheckOnly) { if ($needInstall) { Say WARN 'Dependencies need npm ci' } else { Say PASS 'Dependencies look current' } }
elseif ($needInstall) {
  if ((Run $npm @('ci')) -ne 0) { Stop-Setup 'npm ci failed. Read the error above (network, proxy or disk space are the usual causes).' }
  Say PASS 'npm ci complete'
} else { Say PASS 'Dependencies look current (use -Reinstall to force npm ci)' }

# ---------------------------------------------------------------- 3. tests and build
Say STEP '3. Tests and production build'
if ($CheckOnly -or $SkipTests) { Say INFO 'Tests skipped' }
else {
  if ((Run $npm @('test')) -eq 0) { Say PASS 'Automated tests passed' } else { Say FAIL 'Some tests failed (see above). Setup continues; report the failing test names.' }
}
if ($CheckOnly -or $SkipBuild) { Say INFO 'Build skipped' }
else {
  if ((Run $npm @('run', 'build')) -eq 0) { Say PASS 'Production build succeeded' } else { Say FAIL 'Production build failed (see above).' }
}

# ---------------------------------------------------------------- 4. local Supabase
Say STEP '4. Local Supabase stack (Docker, free, nothing hosted)'
$conn = $null
if (-not $dockerOk) { Say WARN 'Skipped: Docker is not running. The app still works in guest mode.' }
else {
  $s = Capture $npx @('--no-install', 'supabase', 'status', '-o', 'env')
  if ($s.Code -ne 0 -and -not $CheckOnly) {
    Say INFO 'Starting the stack. The first run downloads about 3 GB of images and can take several minutes...'
    if ((Run $npx @('--no-install', 'supabase', 'start')) -ne 0) {
      Say FAIL 'supabase start failed. If a port is busy, run: npm.cmd run integration:preflight   (it names the port).'
    }
    $s = Capture $npx @('--no-install', 'supabase', 'status', '-o', 'env')
  }
  if ($s.Code -eq 0) {
    $envOut = @{}
    foreach ($line in ($s.Out -split "`r?`n")) { if ($line -match '^([A-Z_]+)="?(.*?)"?$') { $envOut[$Matches[1]] = $Matches[2] } }
    $anon = if ($envOut['PUBLISHABLE_KEY']) { $envOut['PUBLISHABLE_KEY'] } else { $envOut['ANON_KEY'] }
    $mail = if ($envOut['MAILPIT_URL']) { $envOut['MAILPIT_URL'] } elseif ($envOut['INBUCKET_URL']) { $envOut['INBUCKET_URL'] } else { 'http://127.0.0.1:54424' }
    if ($envOut['API_URL'] -and $anon -and (Test-PublicKey $anon)) {
      $conn = @{ Api = $envOut['API_URL']; Anon = $anon; Mail = $mail }
      Say PASS "Supabase API $($conn.Api) (public key found, not shown)"
      Say PASS "Email inbox for sign-up links: $($conn.Mail)"
    } else { Say FAIL 'The stack did not report an API URL and a public key.' }
  } elseif ($CheckOnly) { Say WARN 'The local stack is not running.' }
}

# ---------------------------------------------------------------- 5. migrations
Say STEP '5. Database migrations'
$files = @(Get-ChildItem -LiteralPath 'supabase/migrations' -Filter '*.sql' | Sort-Object Name | ForEach-Object { $_.Name.Substring(0, 14) })
Say INFO "$($files.Count) migration files in the repository"
if ($conn) {
  $q = Capture 'docker' @('exec', "supabase_db_$ProjectId", 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', 'select version from supabase_migrations.schema_migrations order by version')
  $applied = @($q.Out -split "`r?`n" | Where-Object { $_ -match '^\d{14}$' })
  $missing = @($files | Where-Object { $applied -notcontains $_ })
  $extra = @($applied | Where-Object { $files -notcontains $_ })
  if ($q.Code -ne 0) { Say FAIL 'Could not read the migration history from the database container.' }
  elseif (-not $missing.Count -and -not $extra.Count) { Say PASS "All $($files.Count) migrations applied to the local database" }
  else {
    if ($missing.Count) { Say FAIL "Not applied: $($missing -join ', '). Fix: npx.cmd supabase db reset   (wipes LOCAL data only)" }
    if ($extra.Count) { Say WARN "Applied but not in this checkout: $($extra -join ', ')" }
  }
} else { Say INFO 'Skipped: local stack not running' }

# ---------------------------------------------------------------- 6. settings files
Say STEP '6. Local settings files'
$envLocal = '.env.local'
if (Test-Path -LiteralPath $envLocal) {
  $e = Read-EnvFile $envLocal
  $url = $e['VITE_SUPABASE_URL']
  $target = if ($url) { ([Uri]$url).Host } else { '(not set)' }
  Say PASS ".env.local exists and was left unchanged (Supabase host: $target)"
  if ($conn -and $url -and $url -ne $conn.Api) { Say INFO "It points at $target, not the local stack. To use the local stack, rename it and run this again." }
} elseif ($conn -and -not $CheckOnly) {
  $text = "# Written by scripts/windows/setup-aura-up.ps1 for the LOCAL Supabase stack. Public values only.`n" +
          "# Everything prefixed VITE_ is visible in the browser. Never put a secret or AI key here.`n" +
          "VITE_SUPABASE_URL=$($conn.Api)`nVITE_SUPABASE_ANON_KEY=$($conn.Anon)`n"
  [System.IO.File]::WriteAllText((Join-Path $root $envLocal), $text, $utf8)
  Say PASS '.env.local created for the local stack'
} else { Say INFO '.env.local not created (local stack not available). The app runs in guest mode.' }

$fnEnv = 'supabase/functions/.env'
if (Test-Path -LiteralPath $fnEnv) {
  Say PASS 'supabase\functions\.env exists and was left unchanged'
} elseif (-not $CheckOnly) {
  $lines = [System.IO.File]::ReadAllLines((Join-Path $root 'supabase/functions/.env.example'))
  $lines = $lines | ForEach-Object { if ($_ -match '^ALLOWED_ORIGIN=') { "ALLOWED_ORIGIN=$AppOrigin" } else { $_ } }
  [System.IO.File]::WriteAllText((Join-Path $root $fnEnv), (($lines -join "`n") + "`n"), $utf8)
  Say PASS 'supabase\functions\.env created from the example (AI off, no key)'
}
$fn = Read-EnvFile $fnEnv
$aiReady = ($fn['AI_ENABLED'] -eq 'true') -and $fn['AI_PROVIDER'] -and $fn['AI_MODEL'] -and $fn['AI_API_KEY']
foreach ($name in @('AI_ENABLED', 'AI_PROVIDER', 'AI_MODEL', 'AI_API_KEY', 'ALLOWED_ORIGIN')) {
  $v = $fn[$name]
  $shown = if (-not $v) { 'empty' } elseif ($name -eq 'AI_API_KEY') { 'set (value not shown)' } else { $v }
  Say INFO ("{0,-15} {1}" -f $name, $shown)
}
if ($fn['ANTHROPIC_BASE_URL']) { Say FAIL 'supabase\functions\.env sets ANTHROPIC_BASE_URL: that is the CI stub override. Remove it.' }
if ($fn['ALLOWED_ORIGIN'] -and $fn['ALLOWED_ORIGIN'] -ne $AppOrigin) { Say WARN "ALLOWED_ORIGIN is $($fn['ALLOWED_ORIGIN']); the dev app runs at $AppOrigin." }

# ---------------------------------------------------------------- 7. security checks
Say STEP '7. Credential safety'
$tracked = @(& git ls-files -- .env.local supabase/functions/.env)
if ($tracked.Count) { Say FAIL "Tracked by git (must never be committed): $($tracked -join ', ')" } else { Say PASS 'Settings files are not tracked by git' }
foreach ($f in @($envLocal, $fnEnv)) {
  if (Test-Path -LiteralPath $f) {
    & git check-ignore -q -- $f
    if ($LASTEXITCODE -eq 0) { Say PASS "$f is git-ignored" } else { Say FAIL "$f is NOT git-ignored" }
  }
}
if (Test-Path -LiteralPath $envLocal) {
  $e = Read-EnvFile $envLocal
  $bad = @($e.Keys | Where-Object { $_ -match '^VITE_.*(SECRET|SERVICE_ROLE|API_KEY)' -or $_ -match '^(AI_API_KEY|ANTHROPIC_API_KEY)$' })
  if ($bad.Count) { Say FAIL ".env.local holds server-only names: $($bad -join ', '). Move them to supabase\functions\.env." } else { Say PASS '.env.local holds no server-only names' }
  if ($e['VITE_SUPABASE_ANON_KEY'] -and -not (Test-PublicKey $e['VITE_SUPABASE_ANON_KEY'])) { Say FAIL 'VITE_SUPABASE_ANON_KEY is not a public anon/publishable key. The app refuses it.' }
}

# ---------------------------------------------------------------- 8. start
Say STEP '8. Start'
if ($CheckOnly -or $NoStart -or -not $conn -or $script:failures) {
  Say INFO 'Not started. To start by hand, use two terminals:'
  Say INFO "  npx.cmd supabase functions serve --env-file supabase\functions\.env"
  Say INFO "  npm.cmd run dev"
} elseif ($onWindows) {
  $cwd = (Get-Location).Path
  Start-Process powershell -WorkingDirectory $cwd -ArgumentList '-NoExit', '-Command', "`$host.UI.RawUI.WindowTitle='Aura-Up Edge Functions'; npx.cmd supabase functions serve --env-file supabase\functions\.env"
  Start-Process powershell -WorkingDirectory $cwd -ArgumentList '-NoExit', '-Command', "`$host.UI.RawUI.WindowTitle='Aura-Up app'; npm.cmd run dev -- --host localhost --port 5173 --strictPort"
  Say PASS 'Opened two windows: "Aura-Up Edge Functions" and "Aura-Up app". Close them (or Ctrl+C) to stop.'
}

# ---------------------------------------------------------------- summary
Say STEP 'Summary'
if ($conn) {
  Say INFO "App:           $AppOrigin  (sign up with any synthetic address, e.g. tester1@example.com)"
  Say INFO "Confirm email: $($conn.Mail)  (local inbox; nothing is sent to the internet)"
  Say INFO 'Then: Coach -> Privacy -> allow the AI service. The diagnostics should show Supabase present and Signed in: Yes.'
}
if ($aiReady) { Say INFO 'Live AI: settings present. Do NOT send a Coach request until you have decided to spend credits (docs\sprint-04\LIVE-AI-ACTIVATION.md section 5).' }
else { Say INFO 'Live AI: off. Missing: AI_ENABLED=true, AI_MODEL and AI_API_KEY in supabase\functions\.env (edit the file yourself; never paste the key into chat).' }
Say INFO 'Stop the database later with: npx.cmd supabase stop   (data is kept). npm.cmd run integration resets this local stack.'
Write-Host ''
if ($script:failures) { Write-Host "$($script:failures) problem(s), $($script:warnings) warning(s)." -ForegroundColor Red; exit 1 }
Write-Host "Done with $($script:warnings) warning(s)." -ForegroundColor Green
