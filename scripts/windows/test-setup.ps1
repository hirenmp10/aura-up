<#
.SYNOPSIS
  Scenario tests for setup-aura-up.ps1. Used by .github/workflows/setup-verification.yml; also runs on Linux/macOS pwsh.

.DESCRIPTION
  Runs the setup script in a series of situations and checks what it prints, which files it writes and its exit code.
  All scenarios use -SkipStack, so no Docker is needed and the results do not depend on the machine.

  It creates and deletes .env.local and supabase/functions/.env in the checkout it is given, so it refuses to run
  where either already exists: point it at a fresh clone, never at a working copy with real settings.

.EXAMPLE
  pwsh -File scripts/windows/test-setup.ps1 -Shell powershell    # test under Windows PowerShell 5.1
#>
param(
  [string]$Shell = 'pwsh',   # the PowerShell that runs setup-aura-up.ps1 (powershell = 5.1, pwsh = 7)
  [switch]$SkipApp           # skip the scenario that starts the dev server
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$setup = Join-Path $root 'scripts/windows/setup-aura-up.ps1'
$envLocal = Join-Path $root '.env.local'
$fnEnv = Join-Path $root 'supabase/functions/.env'
$onWindows = ($env:OS -eq 'Windows_NT')
$results = New-Object System.Collections.ArrayList

if ((Test-Path -LiteralPath $envLocal) -or (Test-Path -LiteralPath $fnEnv)) {
  Write-Host 'Refusing to run: .env.local or supabase/functions/.env exists here. Use a fresh clone.' -ForegroundColor Red
  exit 2
}

function Invoke-Setup([string[]]$Arguments, [string]$Script = $setup) {
  $all = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $Script, '-NonInteractive') + $Arguments
  $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { $out = & $Shell @all 2>&1 | Out-String } finally { $ErrorActionPreference = $old }
  return @{ Code = $LASTEXITCODE; Out = $out }
}
function Hash([string]$Path) { (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash }
function Check([string]$Scenario, [string]$What, [bool]$Ok, [string]$Detail = '') {
  [void]$results.Add([pscustomobject]@{ Scenario = $Scenario; Check = $What; Ok = $Ok })
  if ($Ok) { Write-Host "[PASS] $Scenario - $What" -ForegroundColor Green }
  else { Write-Host "[FAIL] $Scenario - $What" -ForegroundColor Red; if ($Detail) { Write-Host $Detail } }
}
function Remove-Settings { foreach ($f in @($envLocal, $fnEnv)) { if (Test-Path -LiteralPath $f) { Remove-Item -Force -LiteralPath $f } } }

$version = (& $Shell -NoProfile -Command '$PSVersionTable.PSVersion.ToString()' | Out-String).Trim()
Write-Host "Setup script under: $Shell $version"
Write-Host "Project folder: $root (contains a space: $($root.Contains(' ')))"

# 1. Report only: writes nothing, starts nothing.
$s = '1 CheckOnly'
$r = Invoke-Setup @('-CheckOnly', '-SkipStack')
Check $s 'exit code 0' ($r.Code -eq 0) $r.Out
Check $s 'reaches the summary' ($r.Out -match '== Summary')
Check $s 'creates no .env.local' (-not (Test-Path -LiteralPath $envLocal))
Check $s 'creates no supabase/functions/.env' (-not (Test-Path -LiteralPath $fnEnv))
Check $s 'starts nothing' ($r.Out -match 'Not started \(-CheckOnly/-NoStart\)')

# 2. Interrupted install: the npm completion marker is missing.
$s = '2 Interrupted install'
$stamp = Join-Path $root 'node_modules/.package-lock.json'
$moved = "$stamp.moved-by-test"
Move-Item -Force -LiteralPath $stamp -Destination $moved
try {
  $r = Invoke-Setup @('-CheckOnly', '-SkipStack')
  Check $s 'is detected' ($r.Out -match 'Dependencies need npm ci: node_modules is missing or an earlier install did not finish') $r.Out
} finally { Move-Item -Force -LiteralPath $moved -Destination $stamp }
$r = Invoke-Setup @('-CheckOnly', '-SkipStack')
Check $s 'complete install is recognised' ($r.Out -match '\[PASS\] Dependencies complete') $r.Out

# 3. Wrong folder: a copy of the script outside the project stops at once.
$s = '3 Wrong folder'
$elsewhere = Join-Path ([System.IO.Path]::GetTempPath()) ("aura up test " + [guid]::NewGuid().ToString('N').Substring(0, 6))
$copy = Join-Path $elsewhere 'scripts/windows/setup-aura-up.ps1'
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $copy) | Out-Null
Copy-Item -LiteralPath $setup -Destination $copy
try {
  $r = Invoke-Setup @('-CheckOnly') $copy
  Check $s 'exit code 1' ($r.Code -eq 1) $r.Out
  Check $s 'explains the folder' ($r.Out -match 'must stay inside the Aura-Up project folder')
} finally { Remove-Item -Recurse -Force -LiteralPath $elsewhere }

# 4. First real run without Docker: creates the server settings with AI off, no browser settings.
$s = '4 First run (no Docker)'
$r = Invoke-Setup @('-SkipStack', '-SkipTests', '-SkipBuild', '-NoStart')
Check $s 'exit code 0' ($r.Code -eq 0) $r.Out
Check $s 'creates supabase/functions/.env' (Test-Path -LiteralPath $fnEnv)
if (Test-Path -LiteralPath $fnEnv) {
  $bytes = [System.IO.File]::ReadAllBytes($fnEnv)
  $text = [System.Text.Encoding]::UTF8.GetString($bytes)
  Check $s 'file has no UTF-8 BOM' (-not ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF))
  Check $s 'AI is off and no key is set' (($text -match '(?m)^AI_ENABLED=false$') -and ($text -match '(?m)^AI_API_KEY=$'))
  Check $s 'origin is the dev app' ($text -match '(?m)^ALLOWED_ORIGIN=http://localhost:5173$')
}
Check $s 'no .env.local without a stack' (-not (Test-Path -LiteralPath $envLocal))
Check $s 'files are git-ignored' ($r.Out -match '\[PASS\] supabase/functions/.env is git-ignored')

# 5. Existing settings are never overwritten (repeat runs).
$s = '5 Existing settings kept'
[System.IO.File]::WriteAllText($envLocal, "VITE_SUPABASE_URL=https://example-test.supabase.co`nVITE_SUPABASE_ANON_KEY=sb_publishable_test_only`n")
[System.IO.File]::AppendAllText($fnEnv, "# kept-by-test`n")
$before = @{ a = (Hash $envLocal); b = (Hash $fnEnv) }
foreach ($i in 1, 2) { $r = Invoke-Setup @('-SkipStack', '-SkipTests', '-SkipBuild', '-NoStart') }
Check $s 'exit code 0' ($r.Code -eq 0) $r.Out
Check $s '.env.local byte-identical after two runs' ((Hash $envLocal) -eq $before.a)
Check $s 'supabase/functions/.env byte-identical after two runs' ((Hash $fnEnv) -eq $before.b)
Check $s 'says it left them unchanged' (($r.Out -match '\.env\.local exists and was left unchanged \(Supabase host: example-test\.supabase\.co\)') -and ($r.Out -match 'functions\\\.env exists and was left unchanged'))

# 6. A secret in the browser settings is refused.
$s = '6 Secret in .env.local'
[System.IO.File]::WriteAllText($envLocal, "VITE_SUPABASE_URL=https://example-test.supabase.co`nVITE_SUPABASE_ANON_KEY=sb_secret_test_only`nVITE_AI_API_KEY=x`n")
$r = Invoke-Setup @('-SkipStack', '-SkipTests', '-SkipBuild', '-NoStart')
Check $s 'exit code 1' ($r.Code -eq 1) $r.Out
Check $s 'names the server-only variable' ($r.Out -match 'server-only names: VITE_AI_API_KEY')
Check $s 'rejects the secret key' ($r.Out -match 'not a public anon/publishable key')
Check $s 'file still not overwritten' ((Get-Content -Raw -LiteralPath $envLocal) -match 'sb_secret_test_only')
Remove-Item -Force -LiteralPath $envLocal

# 7. Port 5173 held by another program.
$s = '7 Port 5173 busy'
$listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 5173)
$listener.Start()
try {
  $r = Invoke-Setup @('-SkipStack', '-SkipTests', '-SkipBuild', '-NoBrowser')
  Check $s 'exit code 1' ($r.Code -eq 1) $r.Out
  Check $s 'names the port' ($r.Out -match 'Port 5173 is used by')
  if ($onWindows) { Check $s 'names the program (Windows)' ($r.Out -match 'Port 5173 is used by (pwsh|powershell)\.exe \(PID \d+\)') $r.Out }
  Check $s 'does not start a second server' ($r.Out -match 'Not started because of the problems above')
} finally { $listener.Stop() }

# 8. Start the app (guest mode), wait for it, then reuse it on the next run.
if (-not $SkipApp) {
  $s = '8 Start and reuse the app'
  $r = Invoke-Setup @('-SkipStack', '-SkipTests', '-SkipBuild', '-NoBrowser')
  Check $s 'exit code 0' ($r.Code -eq 0) $r.Out
  Check $s 'app answered on 5173' ($r.Out -match '\[PASS\] App running at http://localhost:5173')
  $r = Invoke-Setup @('-SkipStack', '-SkipTests', '-SkipBuild', '-NoBrowser')
  Check $s 'second run reuses it' ($r.Out -match 'already running at http://localhost:5173; it is reused') $r.Out
  # Stop the dev server this scenario started (and its window on Windows).
  if ($onWindows) {
    $c = Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($c) { & taskkill /PID $c.OwningProcess /T /F | Out-Null }
    Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*Aura-Up app (close to stop)*' } | ForEach-Object { & taskkill /PID $_.ProcessId /T /F | Out-Null }
  } else {
    & pkill -f 'run dev -- --host localhost --port 5173' 2>$null
    & pkill -f 'vite --host localhost --port 5173' 2>$null
    Remove-Item -Recurse -Force -LiteralPath (Join-Path $root '.setup-logs') -ErrorAction SilentlyContinue
  }
}

Remove-Settings
$failed = @($results | Where-Object { -not $_.Ok })
Write-Host ''
Write-Host "$($results.Count - $failed.Count)/$($results.Count) checks passed under $Shell." -ForegroundColor $(if ($failed.Count) { 'Red' } else { 'Green' })
if ($env:GITHUB_STEP_SUMMARY) {
  $md = @("### Setup scenarios under ``$Shell``", '', '| Scenario | Check | Result |', '| --- | --- | --- |')
  $md += $results | ForEach-Object { "| $($_.Scenario) | $($_.Check) | $(if ($_.Ok) { 'pass' } else { '**FAIL**' }) |" }
  Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY -Value ($md + '')
}
if ($failed.Count) { exit 1 }
exit 0
