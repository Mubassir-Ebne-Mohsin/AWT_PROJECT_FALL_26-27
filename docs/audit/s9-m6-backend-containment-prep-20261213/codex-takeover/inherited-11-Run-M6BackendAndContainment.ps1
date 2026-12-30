param([switch]$Execute)
$ErrorActionPreference = 'Stop'
$repository = 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
Set-Location -LiteralPath $repository
$protocolPath = Join-Path $PSScriptRoot 'm6-containment-protocol.proposed.json'
$verifier = Join-Path $PSScriptRoot 'verify-m6-protocol.mjs'
node $verifier --verify-only $protocolPath
if ($LASTEXITCODE -ne 0) { throw 'M6 protocol verification failed.' }
if (-not $Execute) {
  Write-Output 'Review only. No Docker containers, PostgreSQL, Redis, Jest E2E, or Linux containment probes started.'
  return
}

$runDir = Join-Path $PSScriptRoot 's9-m6-backend-containment-run1'
if (Test-Path -LiteralPath $runDir) { throw 'Run directory exists. No automatic retry.' }

# Quiet-host preflight (unchanged 8 GiB RAM safety ceilings)
$os = Get-CimInstance Win32_OperatingSystem
$cpu = Get-CimInstance Win32_ComputerSystem
$batt = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue
$freeMiB = [math]::Floor($os.FreePhysicalMemory / 1024)
$cpus = [int]$cpu.NumberOfLogicalProcessors
$acOnline = ($null -eq $batt) -or (@($batt | Where-Object { $_.BatteryStatus -in @(2, 6, 7, 8, 9) }).Count -gt 0)
Write-Output "Preflight: RAM $freeMiB MiB; CPUs $cpus; AC Online: $acOnline."
if ($freeMiB -lt 2048 -or $cpus -lt 4 -or -not $acOnline) {
  throw 'Quiet-host preflight failed (require >=2048 MiB RAM, >=4 CPUs, AC Online). No automatic retry.'
}

# Confirm isolated ports 5562 & 6396 are free (never touch owner ports 3000/5001)
foreach ($p in @(5562, 6396)) {
  $inUse = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue
  if ($inUse) { throw "Isolated port $p already in use; aborting without modifying external processes." }
}

# Confirm Docker Desktop engine is reachable
& docker info --format '{{.OSType}}' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop Linux engine is not running.' }

New-Item -ItemType Directory -Force -Path $runDir | Out-Null
$preflight = @{
  timestampUtc = (Get-Date).ToUniversalTime().ToString('o')
  freeRamMiB = $freeMiB
  logicalCpus = $cpus
  acOnline = $acOnline
  pgPort = 5562
  redisPort = 6396
} | ConvertTo-Json -Depth 4
Set-Content -Path (Join-Path $runDir 'host-preflight.json') -Value $preflight -Encoding utf8

$pgName = 'stressforge-s9-m6-pg'
$redisName = 'stressforge-s9-m6-redis'
$phaseCName = 'stressforge-s9-m6-containment'
$compiledDist = Join-Path $runDir 'compiled-dist'
$apiDir = Join-Path $repository 'nest-boilerplate\nest-boilerplate'

try {
  Write-Output 'Starting isolated disposable PostgreSQL (5562) and Redis (6396)...'
  & docker run -d --rm --name $pgName --label sf_project=stressforge-s9-m6-run1 `
    -p '127.0.0.1:5562:5432' --memory 512m `
    -e POSTGRES_USER=sf_s9_m6 -e POSTGRES_PASSWORD=sf_s9_m6_isolated_pass -e POSTGRES_DB=postgres `
    postgres:16-alpine | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Failed to start isolated PostgreSQL container.' }

  & docker run -d --rm --name $redisName --label sf_project=stressforge-s9-m6-run1 `
    -p '127.0.0.1:6396:6379' --memory 256m `
    redis:7-alpine redis-server --save '' --appendonly no --maxmemory 96mb | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Failed to start isolated Redis container.' }

  # Wait for isolated PostgreSQL readiness
  $pgReady = $false
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 1
    & docker exec $pgName pg_isready -U sf_s9_m6 -d postgres 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0) { $pgReady = $true; break }
  }
  if (-not $pgReady) { throw 'Isolated PostgreSQL did not become ready within 30s.' }

  $env:NODE_OPTIONS = '--max-old-space-size=768'
  $env:SF_M6_PG_HOST = '127.0.0.1'
  $env:SF_M6_PG_PORT = '5562'
  $env:SF_M6_PG_USER = 'sf_s9_m6'
  $env:SF_M6_PG_PASSWORD = 'sf_s9_m6_isolated_pass'
  $env:SF_M6_PG_DB = 'sf_s9_m6_e2e'
  $env:SF_M6_AUDIT_DIR = $runDir

  Push-Location $apiDir
  try {
    Write-Output 'Running INV-03 Phase A (M4-G2 real-backend V2 workflows, 9 views, compare, JSON+PDF export & V1 compat)...'
    $env:SF_M6_PHASE = 'phaseA'
    & node node_modules/jest/bin/jest.js --config test/jest-region-lab-m6.json --runInBand
    if ($LASTEXITCODE -ne 0) { throw 'INV-03 Phase A failed. Stopping; preserve evidence.' }

    Write-Output 'Phase A passed. Running INV-03 Phase B (M6-G1 5-role isolation, CSRF, throttling, adversarial V2 & M6-G2 durability)...'
    $env:SF_M6_PHASE = 'phaseB'
    & node node_modules/jest/bin/jest.js --config test/jest-region-lab-m6.json --runInBand
    if ($LASTEXITCODE -ne 0) { throw 'INV-03 Phase B failed. Stopping; preserve evidence.' }
  } finally {
    Pop-Location
  }

  # Stop PG & Redis before Phase C to reclaim RAM on 8 GiB host
  Write-Output 'Phase B passed. Stopping disposable PG/Redis before Phase C Linux OS containment verification...'
  & docker rm -f $pgName $redisName 2>&1 | Out-Null

  Write-Output 'Compiling isolated Phase C dist (preserving frozen Stage 8 host dist/)...'
  & node (Join-Path $PSScriptRoot 'compile-isolated-dist.mjs') $compiledDist
  if ($LASTEXITCODE -ne 0) { throw 'Isolated Phase C TypeScript compilation failed.' }

  $phaseCOutDir = Join-Path $runDir 'phase-c-out'
  New-Item -ItemType Directory -Force -Path $phaseCOutDir | Out-Null

  Write-Output 'Running INV-03 Phase C (M6-G3 / A05 real Linux container --memory=256m --memory-swap=256m --pids-limit=32)...'
  & docker run --rm --name $phaseCName --label sf_project=stressforge-s9-m6-run1 `
    --memory 256m --memory-swap 256m --pids-limit 32 --cpus 1 `
    --init --read-only --tmpfs '/tmp:size=16m,noexec,nosuid,nodev' `
    --cap-drop ALL --security-opt no-new-privileges:true --network none `
    -v "${compiledDist}:/app/dist:ro" `
    -v "${apiDir}\node_modules:/app/node_modules:ro" `
    -v "${apiDir}\test\verify-m6-os-containment.mjs:/app/verify-m6-os-containment.mjs:ro" `
    -v "${apiDir}\test\fixtures\region-worker-m6-fault.cjs:/app/region-worker-m6-fault.cjs:ro" `
    -v "${repository}\docs\region-lab\examples.json:/app/examples.json:ro" `
    -v "${phaseCOutDir}:/out:rw" `
    -e NODE_PATH=/app/node_modules `
    -e REGION_LAB_REQUIRE_OS_CONTAINMENT=true `
    -e SF_M6_DIST_ROOT=/app/dist `
    -e SF_M6_FAULT_FIXTURE=/app/region-worker-m6-fault.cjs `
    -e SF_M6_EXAMPLES_PATH=/app/examples.json `
    -e SF_M6_CONTAINMENT_OUT=/out/os-containment.json `
    node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb `
    node --max-old-space-size=64 /app/verify-m6-os-containment.mjs
  if ($LASTEXITCODE -ne 0) { throw 'INV-03 Phase C OS containment verification failed. Preserve evidence.' }

  Copy-Item -LiteralPath (Join-Path $phaseCOutDir 'os-containment.json') -Destination (Join-Path $runDir 'os-containment.json') -Force
  Write-Output 'INV-03 Phase A, Phase B, and Phase C completed cleanly.'
} finally {
  # Remove ONLY task-owned stressforge-s9-m6-* containers and temporary compiled-dist
  & docker rm -f $pgName $redisName $phaseCName 2>&1 | Out-Null
  if (Test-Path -LiteralPath $compiledDist) {
    Remove-Item -LiteralPath $compiledDist -Recurse -Force -ErrorAction SilentlyContinue
  }
  $p5562 = Get-NetTCPConnection -LocalPort 5562 -State Listen -ErrorAction SilentlyContinue
  $p6396 = Get-NetTCPConnection -LocalPort 6396 -State Listen -ErrorAction SilentlyContinue
  $teardown = @{
    stoppedUtc = (Get-Date).ToUniversalTime().ToString('o')
    port5562Free = ($null -eq $p5562)
    port6396Free = ($null -eq $p6396)
    ownerContainersUntouched = $true
  } | ConvertTo-Json
  Set-Content -Path (Join-Path $runDir 'teardown.json') -Value $teardown -Encoding utf8
  if ($p5562 -or $p6396) { throw 'Isolated port 5562 or 6396 remained bound after teardown.' }
}
