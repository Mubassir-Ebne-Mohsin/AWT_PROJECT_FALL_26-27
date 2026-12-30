param([switch]$Execute)
$ErrorActionPreference = 'Stop'
$repository = 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
Set-Location -LiteralPath $repository
$protocolPath = Join-Path $PSScriptRoot 'm5-perf-protocol.proposed.json'
$verifier = Join-Path $PSScriptRoot 'verify-m5-protocol.mjs'
$activeReceipt = Join-Path $PSScriptRoot 'approval.active.json'
$consumedMarker = Join-Path $PSScriptRoot 'invocation-consumed.json'
$runDir = Join-Path $PSScriptRoot 's9-m5-perf-a11y-b82381f-postfix-run1'

node $verifier --verify-only $protocolPath
if ($LASTEXITCODE -ne 0) { throw 'M5 V3 protocol verification failed.' }
if (-not $Execute) {
  Write-Output 'Review only. No Next.js build/server, Chrome launch, host sampling, or attempt consumption.'
  return
}

node $verifier --check-approval $protocolPath $activeReceipt
if ($LASTEXITCODE -ne 0) { throw 'No exact active receipt for INV-02 R3; nothing executed.' }
if (Test-Path -LiteralPath $consumedMarker) { throw 'Attempt already consumed; no automatic retry.' }
if (Test-Path -LiteralPath $runDir) { throw 'Run directory exists. No automatic retry.' }

# Quiet-host preflight (matches frozen 8 GiB RAM safety limits; zero Docker/PG/Redis)
$os = Get-CimInstance Win32_OperatingSystem
$cpu = Get-CimInstance Win32_ComputerSystem
$powerHelper = Join-Path $repository 'calibration\region-lab\native\timing-r2-win32-power-status-v2.exe'
$acText = (& $powerHelper | Out-String).Trim()
$acExit = $LASTEXITCODE
$freeMiB = [math]::Floor($os.FreePhysicalMemory / 1024)
$cpus = [int]$cpu.NumberOfLogicalProcessors
$acOnline = ($acExit -eq 0 -and $acText -ceq 'Online')
Write-Output "Preflight: RAM $freeMiB MiB; CPUs $cpus; AC Online: $acOnline ($acText)."
if ($freeMiB -lt 2048 -or $cpus -lt 4 -or -not $acOnline) {
  throw 'Quiet-host preflight failed (require >=2048 MiB RAM, >=4 CPUs, AC Online). Attempt unused.'
}

# Confirm isolated port 3027 is free (never touch owner ports 3000/5001)
$inUse = Get-NetTCPConnection -LocalPort 3027 -State Listen -ErrorAction SilentlyContinue
if ($inUse) { throw 'Port 3027 already in use; aborting without modifying external processes. Attempt unused.' }

node $verifier --consume $protocolPath $activeReceipt
if ($LASTEXITCODE -ne 0) { throw 'Failed to record single-use attempt consumption.' }

New-Item -ItemType Directory -Force -Path $runDir | Out-Null
$preflight = @{
  timestampUtc = (Get-Date).ToUniversalTime().ToString('o')
  freeRamMiB = $freeMiB
  logicalCpus = $cpus
  acOnline = $acOnline
  acRaw = $acText
  port = 3027
  serverMode = 'compiled-production-audit-build'
  dockerAllowed = $false
} | ConvertTo-Json -Depth 4
Set-Content -Path (Join-Path $runDir 'host-preflight.json') -Value $preflight -Encoding utf8

$serverProc = $null
$serverOut = Join-Path $runDir 'next-server.out.log'
$serverErr = Join-Path $runDir 'next-server.err.log'
$buildLog = Join-Path $runDir 'next-build.log'
$webDir = Join-Path $repository 'web'
$auditDistDir = Join-Path $webDir '.next-audit'
try {
  $env:NODE_OPTIONS = '--max-old-space-size=768'
  $env:STRESSFORGE_AUDIT_BUILD = '1'
  $env:STRESSFORGE_BUILD_WORKERS = '1'
  $env:SF_WEB_URL = 'http://127.0.0.1:3027'
  $env:SF_M5_AUDIT_DIR = $runDir
  $env:SF_BROWSER_CHANNEL = 'chrome'

  if (Test-Path -LiteralPath $auditDistDir) {
    Remove-Item -LiteralPath $auditDistDir -Recurse -Force
  }
  Write-Output 'Building isolated compiled Next.js audit bundle (web/.next-audit, 1 worker, 768 MiB heap)...'
  Push-Location $webDir
  try {
    & node 'node_modules\next\dist\bin\next' build --webpack *> $buildLog
    if ($LASTEXITCODE -ne 0) { throw "Isolated Next.js audit build failed (exit $LASTEXITCODE). See $buildLog." }
  } finally {
    Pop-Location
  }

  $serverProc = Start-Process -FilePath 'node' -ArgumentList @('node_modules\next\dist\bin\next', 'start', '-H', '127.0.0.1', '-p', '3027') -WorkingDirectory $webDir -RedirectStandardOutput $serverOut -RedirectStandardError $serverErr -PassThru -WindowStyle Hidden

  $ready = $false
  for ($i = 0; $i -lt 60; $i++) {
    if ($serverProc.HasExited) {
      $errTail = (Get-Content -LiteralPath $serverErr -ErrorAction SilentlyContinue | Select-Object -Last 10) -join "`n"
      throw "Isolated Next.js server exited early (code $($serverProc.ExitCode)): $errTail"
    }
    Start-Sleep -Seconds 1
    try {
      $resp = Invoke-WebRequest -Uri 'http://127.0.0.1:3027/region-lab' -UseBasicParsing -TimeoutSec 3
      if ($resp.StatusCode -eq 200) { $ready = $true; break }
    } catch {}
  }
  if (-not $ready) { throw 'Isolated Next.js server on 127.0.0.1:3027 did not become ready within 60s.' }

  foreach ($warmPath in @('/region-lab/experiments', '/region-lab/experiments/22222222-2222-4222-8222-222222222222', '/region-lab/runs/33333333-3333-4333-8333-333333333333')) {
    try { Invoke-WebRequest -Uri ("http://127.0.0.1:3027$warmPath") -UseBasicParsing -TimeoutSec 15 | Out-Null } catch {}
  }
  Write-Output 'Isolated compiled Next.js server ready and routes pre-warmed on 127.0.0.1:3027.'

  Write-Output 'Running INV-02 R3 Phase A (M5-G1 measured canvas performance: 6n/3e + 36n/120e)...'
  $env:SF_M5_PHASE = 'phaseA'
  Push-Location $webDir
  try {
    & npx playwright test tests/browser/region-lab-m5-perf-a11y.spec.ts --project=1440-dark --workers=1 --retries=0
    if ($LASTEXITCODE -ne 0) { throw 'INV-02 R3 Phase A failed. Stopping before Phase B; preserve evidence.' }
    if (-not (Test-Path -LiteralPath (Join-Path $runDir 'perf-verification.json'))) { throw 'Missing perf-verification.json after Phase A.' }

    Write-Output 'Phase A passed. Running INV-02 R3 Phase B (automated M5-G2 responsive themes, 7 UI states, Back/Forward & linkage)...'
    $env:SF_M5_PHASE = 'phaseB'
    & npx playwright test tests/browser/region-lab-m5-perf-a11y.spec.ts --project=1440-dark --workers=1 --retries=0
    if ($LASTEXITCODE -ne 0) { throw 'INV-02 R3 Phase B failed. Preserve evidence; do not retry.' }
    if (-not (Test-Path -LiteralPath (Join-Path $runDir 'a11y-verification.json'))) { throw 'Missing a11y-verification.json after Phase B.' }
  } finally {
    Pop-Location
  }
  Write-Output 'INV-02 R3 Phase A and Phase B completed cleanly; saved-evidence review required.'
} finally {
  if ($serverProc -and -not $serverProc.HasExited) {
    & taskkill /PID $serverProc.Id /T /F 2>&1 | Out-Null
    Start-Sleep -Seconds 1
  }
  if (Test-Path -LiteralPath $auditDistDir) {
    Remove-Item -LiteralPath $auditDistDir -Recurse -Force -ErrorAction SilentlyContinue
  }
  $stillBound = Get-NetTCPConnection -LocalPort 3027 -State Listen -ErrorAction SilentlyContinue
  $teardown = @{
    stoppedUtc = (Get-Date).ToUniversalTime().ToString('o')
    port3027Free = ($null -eq $stillBound)
    auditDistRemoved = (-not (Test-Path -LiteralPath $auditDistDir))
  } | ConvertTo-Json
  Set-Content -Path (Join-Path $runDir 'teardown.json') -Value $teardown -Encoding utf8
  if ($stillBound) { throw 'Port 3027 remained bound after teardown.' }
}
