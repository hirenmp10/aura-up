# Windows PowerShell 5.1+. Read-only. Does not source .env files or invoke the Coach.
param([ValidateRange(1,65535)][int]$Port = 5173)

function Write-CoachCheck([string]$Result, [string]$Message) {
    Write-Output ("[{0}] {1}" -f $Result, $Message)
}

$root = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json'))) {
    Write-CoachCheck FAIL 'Place this script in the AuraUp scripts directory. package.json was not found.'
    return
}
Write-CoachCheck PASS 'Found project root'
foreach ($tool in @('git','node','npm','docker')) {
    if (Get-Command $tool -ErrorAction SilentlyContinue) { Write-CoachCheck PASS "$tool found" }
    else { Write-CoachCheck WARNING "$tool missing from PATH" }
}
if (-not (Test-Path (Join-Path $root 'node_modules/.bin/playwright.cmd'))) {
    Write-CoachCheck WARNING 'Install locked dependencies with npm ci before checking the pinned browser.'
}
foreach ($file in @('evaluation/scenarios.jsonl','scripts/coach-lab.mjs','src/engine/review.ts','src/services/ai.ts','src/services/aiGateway.ts','src/services/coachContext.ts','src/pages/Coach.tsx','supabase/functions/coach/index.ts','supabase/functions/_shared/anthropic.ts')) {
    if (Test-Path -LiteralPath (Join-Path $root $file)) { Write-CoachCheck PASS $file }
    else { Write-CoachCheck FAIL "Incomplete checkout. Missing $file" }
}
try {
    $pkg = Get-Content -Raw -LiteralPath (Join-Path $root 'package.json') -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
    foreach ($name in @('dev','test','build','integration:preflight','coach:eval','coach:simulate','coach:report','coach:cost')) {
        if ($pkg.scripts.$name) { Write-CoachCheck PASS "npm script $name exists" }
        else { Write-CoachCheck WARNING "npm script $name is missing" }
    }
    $missing = 0
    foreach ($name in @($pkg.dependencies.psobject.Properties.Name) + @($pkg.devDependencies.psobject.Properties.Name)) {
        if (-not (Test-Path -LiteralPath (Join-Path $root "node_modules/$name/package.json"))) { $missing++ }
    }
    if ($missing) { Write-CoachCheck FAIL "$missing direct dependencies missing. Review npm ci prerequisites." }
    else { Write-CoachCheck PASS 'Direct dependency folders found. Versions not checked.' }
} catch { Write-CoachCheck FAIL 'Cannot read package.json. Check the working copy.' }

if (Get-Command git.exe -ErrorAction SilentlyContinue) {
    $head = & git.exe -C $root rev-parse --short HEAD 2>$null
    $branch = & git.exe -C $root branch --show-current 2>$null
    if ($head) { Write-CoachCheck PASS "Git branch $branch at $head" }
    else { Write-CoachCheck WARNING 'No Git checkpoint found.' }
} else { Write-CoachCheck UNKNOWN 'Git unavailable on PATH.' }
foreach ($tool in @('node.exe','npm.cmd')) {
    if (Get-Command $tool -ErrorAction SilentlyContinue) {
        $version = & $tool --version 2>$null | Select-Object -First 1
        if ($version -match '^v?\d+\.\d+\.\d+$') { Write-CoachCheck PASS "$tool $version" }
        else { Write-CoachCheck UNKNOWN "$tool version could not be read." }
    } else { Write-CoachCheck FAIL "$tool missing from PATH. Local development requires Node and npm." }
}
if ((Test-Path -LiteralPath (Join-Path $root 'node_modules/.bin/supabase.cmd')) -or (Get-Command supabase.exe -ErrorAction SilentlyContinue)) {
    Write-CoachCheck PASS 'Supabase CLI found. Login and deployment not checked.'
} else { Write-CoachCheck WARNING 'No Supabase CLI found. Local stack diagnostics may be unavailable.' }

$keys = @('VITE_SUPABASE_URL','VITE_SUPABASE_ANON_KEY')
$values = @{}
foreach ($file in @('.env','.env.local','.env.development','.env.development.local')) {
    $path = Join-Path $root $file
    if (-not (Test-Path -LiteralPath $path)) { Write-CoachCheck UNKNOWN "$file absent (optional)"; continue }
    Write-CoachCheck PASS "$file present"
    try {
        foreach ($line in (Get-Content -LiteralPath $path -ErrorAction Stop)) {
            if ($line -match '^\s*(?:export\s+)?(VITE_SUPABASE_URL|VITE_SUPABASE_ANON_KEY)\s*=\s*(.*)$') {
                $values[$Matches[1]] = $Matches[2].Trim().Trim('"').Trim("'")
            }
            if ($line -match '^\s*(?:export\s+)?VITE_\w*(SERVICE_ROLE|AI_API_KEY|ANTHROPIC_API_KEY)\s*=') {
                Write-CoachCheck FAIL 'Possible privileged browser variable. Review before running or sharing any build.'
            }
        }
    } catch { Write-CoachCheck UNKNOWN "Could not read $file" }
}
foreach ($key in $keys) {
    $value = [Environment]::GetEnvironmentVariable($key)
    if ($null -eq $value) { $value = $values[$key] }
    if (-not $value) { Write-CoachCheck WARNING "$key missing. Guest rules remain available." }
    elseif ($value -match 'YOUR[_-]|placeholder|example\.com|changeme|^sb_secret_|^<|^\$') {
        Write-CoachCheck FAIL "$key looks like a placeholder or unsafe value. Check locally before use."
    } elseif ($key -eq 'VITE_SUPABASE_URL' -and $value -notmatch '^https?://') {
        Write-CoachCheck FAIL 'Supabase URL lacks an HTTP or HTTPS scheme.'
    } else { Write-CoachCheck PASS "$key present. Authenticity and permissions unverified." }
}
try {
    $response = Invoke-WebRequest -UseBasicParsing -Method Head -Uri "http://127.0.0.1:$Port/" -TimeoutSec 3 -MaximumRedirection 0 -ErrorAction Stop
    Write-CoachCheck PASS "Local HTTP server responds on $Port. App identity unverified."
} catch { Write-CoachCheck WARNING "No successful local HEAD response on $Port. Check the Vite port and server." }
Write-CoachCheck UNKNOWN 'Hosted deployment, sign-in, consent, quotas, provider credentials and live replies require separate checks.'
