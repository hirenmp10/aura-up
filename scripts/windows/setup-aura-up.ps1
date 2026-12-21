<#
.SYNOPSIS
  Prepares and starts Aura-Up on Windows against a LOCAL Supabase stack (Docker). Safe to re-run.

.DESCRIPTION
  It never:
    * overwrites .env.local or supabase\functions\.env, or prints keys or AI_API_KEY's value,
    * resets, wipes or "--no-backup" stops the database (restarts keep all local data),
    * stops another project's containers or any program it did not identify as this app's own dev server,
    * contacts a hosted Supabase project or an AI provider, commits, pushes, deploys or spends money.

  Steps: tools (offers winget installs; starts Docker Desktop if it is stopped) -> npm ci when needed (also after an
  interrupted install) -> tests and build -> local Supabase stack, which also serves the Edge Functions -> migrations ->
  settings files (created only when missing) -> credential checks -> waits for the backend, then starts the app and
  opens the browser.

.EXAMPLE
  npm.cmd run setup                       # or double-click "Setup Aura-Up.cmd" in the project folder
  npm.cmd run setup -- -CheckOnly         # report only: installs, starts and writes nothing
  npm.cmd run setup -- -SkipTests -NoStart
#>
param(
  [switch]$CheckOnly,      # report only: no installs, no Docker start, no file writes, nothing started
  [switch]$SkipTests,
  [switch]$SkipBuild,
  [switch]$SkipStack,      # leave Docker and the local Supabase stack alone (the app then runs in guest mode)
  [switch]$NoStart,        # prepare everything but do not start the app
  [switch]$NoBrowser,      # start the app but do not open a browser
  [switch]$Reinstall,      # run npm ci even if node_modules looks complete
  [switch]$NonInteractive  # never ask (implied when the CI variable is set)
)

$ErrorActionPreference = 'Stop'
$script:failures = 0
$script:warnings = 0
$onWindows = ($env:OS -eq 'Windows_NT')
$interactive = -not ($NonInteractive -or $env:CI -or $CheckOnly) -and [Environment]::UserInteractive
$npm = if ($onWindows) { 'npm.cmd' } else { 'npm' }
$npx = if ($onWindows) { 'npx.cmd' } else { 'npx' }
$utf8 = New-Object System.Text.UTF8Encoding($false)   # no BOM: Vite must read the first key name intact
$ProjectId = 'fitnessapp-integration'
$AppPort = 5173
$AppOrigin = "http://localhost:$AppPort"
$AppTitle = '<title>(Aura-Up|FitnessApp)</title>'  # regex; FitnessApp is a copy started before the rename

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
# Windows PowerShell 5.1 turns a native command's stderr into a terminating error while
# $ErrorActionPreference is 'Stop' (npm, git and the Supabase CLI write progress there).
# Native commands therefore run with 'Continue' and are judged by their exit code.
function Run([string]$Exe, [string[]]$Arguments) {
  # Output goes straight to the console, so the function returns only the exit code.
  $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { & $Exe @Arguments 2>&1 | ForEach-Object { "$_" } | Out-Host } finally { $ErrorActionPreference = $old }
  return $LASTEXITCODE
}
function Capture([string]$Exe, [string[]]$Arguments) {
  $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { $out = & $Exe @Arguments 2>&1 | Out-String } catch { $out = "$_" } finally { $ErrorActionPreference = $old }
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
function Get-Http([string]$Url) {
  # Works in Windows PowerShell 5.1 and PowerShell 7; returns the status (0 = no answer) and the body.
  $resp = $null
  try {
    $req = [System.Net.WebRequest]::Create($Url); $req.Timeout = 5000; $req.Proxy = $null
    $resp = $req.GetResponse()
  } catch [System.Net.WebException] { $resp = $_.Exception.Response } catch { $resp = $null }
  if (-not $resp) { return @{ Code = 0; Body = '' } }
  try { $body = (New-Object System.IO.StreamReader($resp.GetResponseStream())).ReadToEnd() } catch { $body = '' }
  $code = [int]$resp.StatusCode; $resp.Close()
  return @{ Code = $code; Body = $body }
}
function Test-PortFree([int]$Port) {
  foreach ($address in @([System.Net.IPAddress]::Any, [System.Net.IPAddress]::Loopback)) {
    $l = New-Object System.Net.Sockets.TcpListener($address, $Port)
    try { $l.Start(); $l.Stop() } catch { return $false }
  }
  return $true
}
function Get-PortOwner([int]$Port) {
  # Windows only: the program listening on the port, for a precise message. Elsewhere: unknown.
  if (-not (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue)) { return $null }
  $c = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $c) { return $null }
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)" -ErrorAction SilentlyContinue
  if (-not $p) { return @{ Id = $c.OwningProcess; Name = 'unknown'; Line = '' } }
  return @{ Id = $p.ProcessId; Name = $p.Name; Line = [string]$p.CommandLine }
}
function Wait-Until([string]$What, [int]$Seconds, [scriptblock]$Ready) {
  $deadline = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $deadline) { if (& $Ready) { return $true }; Start-Sleep -Seconds 2 }
  Say FAIL "$What did not become ready within $Seconds seconds."
  return $false
}
function Update-SessionPath {
  # After a winget install, pick up the new PATH without opening a new terminal.
  if ($onWindows) { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
}
function Install-WithWinget([string]$Name, [string]$Id) {
  if (-not $onWindows -or -not (Get-Command winget -ErrorAction SilentlyContinue)) { return $false }
  if (-not $interactive) { Say INFO "Install it with: winget install -e --id $Id"; return $false }
  $answer = Read-Host "$Name is missing. Install it now with winget (Windows may ask for permission)? [Y/n]"
  if ($answer -and $answer -notmatch '^[Yy]') { return $false }
  if ((Run 'winget' @('install', '-e', '--id', $Id, '--accept-package-agreements', '--accept-source-agreements')) -ne 0) { Say WARN "winget could not install $Name."; return $false }
  Update-SessionPath
  return $true
}
function Get-DockerState {
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { return 'missing' }
  $d = Capture 'docker' @('info', '--format', '{{.OSType}}')
  if ($d.Code -ne 0) { return 'stopped' }
  return $d.Out.Trim()   # 'linux' or 'windows'
}

# ---------------------------------------------------------------- 1. project and tools
Say STEP '1. Project and tools'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$isRepo = (Test-Path -LiteralPath (Join-Path $root 'package.json')) -and (Test-Path -LiteralPath (Join-Path $root 'supabase/config.toml')) -and
          ((Get-Content -Raw -LiteralPath (Join-Path $root 'package.json')) -match '"name":\s*"fitnessapp"')
if (-not $isRepo) { Stop-Setup "This script must stay inside the Aura-Up project folder (scripts\windows). It is running from $PSScriptRoot." }
Set-Location -LiteralPath $root
Say PASS "Project folder: $root"
if ($env:OneDrive -and $root.StartsWith($env:OneDrive, [StringComparison]::OrdinalIgnoreCase)) {
  Say WARN 'The project is inside OneDrive. Syncing node_modules is slow and can lock files; a folder such as C:\dev\aura-up is safer.'
}

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  if (-not (Install-WithWinget 'Git' 'Git.Git') -or -not (Get-Command git -ErrorAction SilentlyContinue)) { Stop-Setup 'Git is not installed (https://git-scm.com/download/win).' }
}
$nodeOk = $false
if (Get-Command node -ErrorAction SilentlyContinue) { $nodeOk = ([int]((& node --version).TrimStart('v').Split('.')[0]) -ge 22) }
if (-not $nodeOk) {
  Say WARN 'Node.js 22 or newer is required.'
  if (-not (Install-WithWinget 'Node.js LTS' 'OpenJS.NodeJS.LTS') -or -not (Get-Command node -ErrorAction SilentlyContinue)) { Stop-Setup 'Install Node.js 22 or 24 LTS (https://nodejs.org), then run this again.' }
  if ([int]((& node --version).TrimStart('v').Split('.')[0]) -lt 22) { Stop-Setup "Node $(& node --version) is too old; install Node 22 or 24 LTS." }
}
Say PASS "Node $(& node --version), npm $(& $npm --version)"

$branch = (& git rev-parse --abbrev-ref HEAD).Trim()
$head = (& git rev-parse --short HEAD).Trim()
Say INFO "Branch $branch at $head"
if ((Capture git @('merge-base', '--is-ancestor', '220a71a', 'HEAD')).Code -ne 0) { Say WARN 'This checkout does not contain the Sprint 03 merge (220a71a). Get development/ai-coach-latest first.' }
$dirty = @(& git status --porcelain)
if ($dirty.Count) { Say INFO "Uncommitted changes ($($dirty.Count)) are left untouched." } else { Say PASS 'Working tree clean' }

$docker = 'skipped'
if ($SkipStack) { Say INFO 'Docker and the local stack skipped (-SkipStack).' }
else {
  $docker = Get-DockerState
  if ($docker -eq 'missing') {
    Say WARN 'Docker Desktop is not installed. It runs the local database, login and Coach gateway.'
    if (Install-WithWinget 'Docker Desktop' 'Docker.DockerDesktop') { Say INFO 'Docker Desktop installed. Restart Windows if it asks, open Docker Desktop once to accept its terms, then run this again.' }
    else { Say INFO 'Download: https://docs.docker.com/desktop/setup/install/windows-install/' }
    $docker = 'missing'
  }
  if ($docker -eq 'stopped') {
    $desktop = if ($env:ProgramFiles) { Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe' } else { '' }
    if ($onWindows -and -not $CheckOnly -and $desktop -and (Test-Path -LiteralPath $desktop)) {
      Say INFO 'Docker is installed but not running. Starting Docker Desktop (up to 3 minutes)...'
      Start-Process -FilePath $desktop | Out-Null
      if (Wait-Until 'Docker Desktop' 180 { (Get-DockerState) -notin @('stopped', 'missing') }) { $docker = Get-DockerState }
    } else { Say WARN 'Docker is installed but its engine is not running. Start Docker Desktop and wait for "Engine running".' }
  }
  if ($docker -eq 'windows') {
    $cli = if ($env:ProgramFiles) { Join-Path $env:ProgramFiles 'Docker\Docker\DockerCli.exe' } else { '' }
    if (-not $CheckOnly -and $cli -and (Test-Path -LiteralPath $cli)) {
      Say INFO 'Docker Desktop is in Windows-containers mode; Supabase needs Linux containers. Switching...'
      & $cli -SwitchLinuxEngine | Out-Null
      if (Wait-Until 'Docker (Linux containers)' 120 { (Get-DockerState) -eq 'linux' }) { $docker = 'linux' }
    } else { Say WARN 'Docker runs Windows containers only (no Linux engine here). The local Supabase stack needs Linux containers.' }
  }
  if ($docker -eq 'linux') { Say PASS 'Docker engine running (Linux containers)' }
}
$dockerOk = ($docker -eq 'linux')

# ---------------------------------------------------------------- 2. dependencies
Say STEP '2. Dependencies'
$stamp = 'node_modules/.package-lock.json'
$why = $null
if ($Reinstall) { $why = 'requested with -Reinstall' }
elseif (-not (Test-Path -LiteralPath $stamp)) { $why = 'node_modules is missing or an earlier install did not finish' }
elseif ((Get-Item -Force -LiteralPath 'package-lock.json').LastWriteTimeUtc -gt (Get-Item -Force -LiteralPath $stamp).LastWriteTimeUtc) { $why = 'package-lock.json changed' }
else {
  foreach ($bin in @('vite', 'vitest', 'tsc', 'supabase')) { if (-not (Test-Path -LiteralPath "node_modules/.bin/$bin")) { $why = "the $bin command is missing (interrupted install)"; break } }
  # The CLI binary comes from a per-platform optional package, so ask it to run.
  if (-not $why -and (Capture $npx @('--no-install', 'supabase', '--version')).Code -ne 0) { $why = 'the Supabase CLI does not run (interrupted install)' }
}
if (-not $why) { Say PASS 'Dependencies complete' }
elseif ($CheckOnly) { Say WARN "Dependencies need npm ci: $why" }
else {
  Say INFO "Running npm ci: $why"
  # On Windows a running dev server of this project locks files that npm ci must replace.
  $owner = Get-PortOwner $AppPort
  if ($owner -and $owner.Name -eq 'node.exe' -and $owner.Line -like "*$root*") { Say INFO "Stopping this project's dev server (PID $($owner.Id)) so files can be replaced."; Stop-Process -Id $owner.Id -Force }
  $code = Run $npm @('ci')
  if ($code -ne 0) { Say INFO 'npm ci failed; retrying once (network hiccups are common)...'; $code = Run $npm @('ci') }
  if ($code -ne 0) { Stop-Setup 'npm ci failed twice. Read the error above (network, proxy, antivirus locks or disk space are the usual causes).' }
  Say PASS 'npm ci complete'
}

# ---------------------------------------------------------------- 3. tests and build
Say STEP '3. Tests and production build'
if ($CheckOnly -or $SkipTests) { Say INFO 'Tests skipped' }
elseif ((Run $npm @('test')) -eq 0) { Say PASS 'Automated tests passed' }
else { Say FAIL 'Some tests failed (see above). Setup continues; report the failing test names.' }
if ($CheckOnly -or $SkipBuild) { Say INFO 'Build skipped' }
elseif ((Run $npm @('run', 'build')) -eq 0) { Say PASS 'Production build succeeded' }
else { Say FAIL 'Production build failed (see above).' }

# ---------------------------------------------------------------- 4. local Supabase
Say STEP '4. Local Supabase stack (Docker, free, nothing hosted)'
$conn = $null
$fnEnv = 'supabase/functions/.env'
if (Test-Path -LiteralPath 'supabase/.temp/project-ref') {
  Say INFO "This folder is linked to hosted project $((Get-Content -Raw -LiteralPath 'supabase/.temp/project-ref').Trim()). This script never pushes to it."
}
if (-not $dockerOk) { Say INFO 'Skipped: no Linux Docker engine. The app still runs in guest mode.' }
else {
  $others = @((Capture docker @('ps', '--format', '{{.Names}}')).Out -split "`r?`n" | Where-Object { $_ -match '^supabase_db_(.+)$' -and $Matches[1] -ne $ProjectId } | ForEach-Object { $_.Substring(12) })
  foreach ($o in $others) { Say WARN "Another Supabase project's stack ($o) is running and may hold the same ports. It is left alone; stop it with: npx.cmd supabase stop --project-id $o   (keeps its data)" }

  $s = Capture $npx @('--no-install', 'supabase', 'status', '-o', 'env')
  if ($s.Code -eq 0 -and -not $CheckOnly -and (Test-Path -LiteralPath $fnEnv)) {
    # The Edge Functions read supabase/functions/.env when the stack starts; restart (data kept) if it changed since.
    $started = Capture 'docker' @('inspect', '--format', '{{.State.StartedAt}}', "supabase_edge_runtime_$ProjectId")
    if ($started.Code -eq 0) {
      $since = [DateTime]::Parse($started.Out.Trim()).ToUniversalTime()
      if ((Get-Item -Force -LiteralPath $fnEnv).LastWriteTimeUtc -gt $since) {
        Say INFO 'supabase\functions\.env changed since the stack started. Restarting the stack so the Coach gateway reads it (data is kept)...'
        Run $npx @('--no-install', 'supabase', 'stop') | Out-Null
        $s = @{ Code = 1 }
      }
    }
  }
  if ($s.Code -ne 0 -and -not $CheckOnly) {
    $busy = @()
    $ports = & node -e "import('./scripts/integration/ports.mjs').then(m => console.log(Object.entries(m.STACK_PORTS).map(([s, p]) => s + '=' + p).join('\n')))"
    foreach ($entry in $ports) {
      $name, $port = $entry.Split('=')
      if (-not (Test-PortFree ([int]$port))) {
        $o = Get-PortOwner ([int]$port)
        $label = if ($o) { "$name port $port (used by $($o.Name), PID $($o.Id))" } else { "$name port $port" }
        $busy += $label
      }
    }
    if ($busy.Count) { Say FAIL "Ports needed by the local stack are busy: $($busy -join '; '). Close that program and run this again." }
    else {
      # Files that `supabase start` reads should exist first; step 6 still never overwrites them.
      if (-not (Test-Path -LiteralPath $fnEnv)) {
        $lines = [System.IO.File]::ReadAllLines((Join-Path $root 'supabase/functions/.env.example')) | ForEach-Object { if ($_ -match '^ALLOWED_ORIGIN=') { "ALLOWED_ORIGIN=$AppOrigin" } else { $_ } }
        [System.IO.File]::WriteAllText((Join-Path $root $fnEnv), (($lines -join "`n") + "`n"), $utf8)
        Say PASS 'supabase\functions\.env created from the example (AI off, no key)'
      }
      Say INFO 'Starting the stack. The first run downloads about 3 GB of images and can take several minutes...'
      $code = Run $npx @('--no-install', 'supabase', 'start')
      if ($code -ne 0) { Say INFO 'supabase start failed; retrying once...'; $code = Run $npx @('--no-install', 'supabase', 'start') }
      if ($code -ne 0) { Say FAIL 'supabase start failed twice (see above). Your data volumes are untouched.' }
      $s = Capture $npx @('--no-install', 'supabase', 'status', '-o', 'env')
    }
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
    # Applying them would mean a reset, which wipes local data: reported, never done automatically.
    if ($missing.Count) { Say FAIL "Not applied: $($missing -join ', '). To apply, run: npx.cmd supabase migration up   (keeps data)" }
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
# Vite gives these files priority over .env.local in development.
foreach ($f in @('.env.development.local', '.env.development')) {
  if ((Read-EnvFile $f).ContainsKey('VITE_SUPABASE_URL')) { Say WARN "$f sets VITE_SUPABASE_URL and overrides .env.local while developing." }
}

if (Test-Path -LiteralPath $fnEnv) {
  Say PASS 'supabase\functions\.env exists and was left unchanged'
} elseif (-not $CheckOnly) {
  $lines = [System.IO.File]::ReadAllLines((Join-Path $root 'supabase/functions/.env.example')) | ForEach-Object { if ($_ -match '^ALLOWED_ORIGIN=') { "ALLOWED_ORIGIN=$AppOrigin" } else { $_ } }
  [System.IO.File]::WriteAllText((Join-Path $root $fnEnv), (($lines -join "`n") + "`n"), $utf8)
  Say PASS 'supabase\functions\.env created from the example (AI off, no key)'
}
$fn = Read-EnvFile $fnEnv
$aiReady = ($fn['AI_ENABLED'] -eq 'true') -and $fn['AI_PROVIDER'] -and $fn['AI_MODEL'] -and $fn['AI_API_KEY']
foreach ($name in @('AI_ENABLED', 'AI_PROVIDER', 'AI_MODEL', 'AI_BASE_URL', 'AI_API_KEY', 'ALLOWED_ORIGIN')) {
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
# Vite may listen on IPv4 or IPv6 loopback, so ask over HTTP first and probe the IPv4 sockets as well.
$appState = 'free'
$page = Get-Http $AppOrigin
if ($page.Code -eq 200 -and ($page.Body -match $AppTitle)) { $appState = 'ours' }
elseif ($page.Code -ne 0 -or -not (Test-PortFree $AppPort)) { $appState = 'other' }
if ($appState -eq 'ours') { Say PASS "The app is already running at $AppOrigin; it is reused, not started twice." }
elseif ($appState -eq 'other') {
  $o = Get-PortOwner $AppPort
  $who = if ($o) { "$($o.Name) (PID $($o.Id))" } else { 'another program' }
  Say FAIL "Port $AppPort is used by $who. Sign-in links only return to $AppOrigin, so close that program and run this again."
}

$backendReady = $false
if ($conn -and -not $CheckOnly) {
  # The stack serves the Edge Functions itself; a 401 JSON answer means the Coach gateway booted and checks logins.
  Say INFO 'Waiting for the Coach gateway (the first boot downloads its packages)...'
  $backendReady = Wait-Until 'The Coach gateway' 180 { $r = Get-Http "$($conn.Api)/functions/v1/coach"; ($r.Code -eq 401) -and $r.Body.Contains('unauthorised') }
  if ($backendReady) { Say PASS 'Backend ready: database, login and Coach gateway answer' }
}

if ($CheckOnly -or $NoStart) { Say INFO "Not started (-CheckOnly/-NoStart). To start by hand: $npm run dev" }
elseif ($script:failures) { Say INFO 'Not started because of the problems above.' }
elseif ($appState -eq 'free') {
  if (-not $conn) { Say INFO 'Starting in guest mode (no local stack).' }
  $devArgs = @('run', 'dev', '--', '--host', 'localhost', '--port', "$AppPort", '--strictPort')
  if ($onWindows) {
    Start-Process powershell -WorkingDirectory $root -ArgumentList '-NoExit', '-Command', "`$host.UI.RawUI.WindowTitle='Aura-Up app (close to stop)'; npm.cmd $($devArgs -join ' ')"
  } else {
    New-Item -ItemType Directory -Force -Path '.setup-logs' | Out-Null
    $p = Start-Process $npm -ArgumentList $devArgs -WorkingDirectory $root -RedirectStandardOutput '.setup-logs/app.log' -RedirectStandardError '.setup-logs/app.err.log' -PassThru
    Say INFO "App started in the background (PID $($p.Id)); log in .setup-logs/app.log"
  }
  if (Wait-Until 'The app' 90 { $r = Get-Http $AppOrigin; ($r.Code -eq 200) -and ($r.Body -match $AppTitle) }) { Say PASS "App running at $AppOrigin"; $appState = 'ours' }
}
if ($appState -eq 'ours' -and -not $CheckOnly -and -not $NoStart -and -not $NoBrowser -and $interactive) { Start-Process $AppOrigin }

# ---------------------------------------------------------------- summary
Say STEP 'Summary'
if ($conn) {
  Say INFO "App:           $AppOrigin  (sign up with any synthetic address, e.g. tester1@example.com)"
  Say INFO "Confirm email: $($conn.Mail)  (local inbox; nothing is sent to the internet)"
  Say INFO 'Then: Coach -> Privacy -> allow the AI service. The diagnostics should show Supabase present and Signed in: Yes.'
}
if ($aiReady) {
  if ($fn['AI_PROVIDER'] -eq 'anthropic' -or -not $fn['AI_PROVIDER']) { Say INFO 'Live AI: Anthropic settings present. Each Coach question is billed: do NOT ask one until you have decided to spend credits (docs\sprint-04\LIVE-AI-ACTIVATION.md section 5).' }
  else { Say INFO ('Live AI: provider ' + $fn['AI_PROVIDER'] + '. Check its free-tier limits and data use first (docs\sprint-04\AI-PROVIDERS.md); use synthetic data until you are happy with them.') }
}
else { Say INFO 'Live AI: off. Edit supabase\functions\.env yourself (AI_ENABLED, AI_MODEL, AI_API_KEY; never paste the key into chat), then run setup again: it restarts the gateway with them.' }
Say INFO 'Stop the database later with: npx.cmd supabase stop   (data is kept). npm.cmd run integration resets this local stack.'
Write-Host ''
if ($script:failures) { Write-Host "$($script:failures) problem(s), $($script:warnings) warning(s)." -ForegroundColor Red; exit 1 }
Write-Host "Done with $($script:warnings) warning(s)." -ForegroundColor Green
exit 0
