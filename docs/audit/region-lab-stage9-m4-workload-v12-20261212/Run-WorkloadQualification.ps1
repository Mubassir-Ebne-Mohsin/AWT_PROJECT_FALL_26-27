param([switch]$Execute)
$ErrorActionPreference = 'Stop'
$repository = 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
Set-Location -LiteralPath $repository
$packetPath = Join-Path $PSScriptRoot 'runtime-qualification.proposed.json'
$plan = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'activation-plan.proposed.json') -Raw | ConvertFrom-Json
$cli = Join-Path $repository 'calibration\region-lab\stage9-qualification\workload-cli-v12.mjs'
if ((Get-FileHash -LiteralPath $packetPath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $plan.packetSha256) { throw 'Packet hash changed.' }
& node $cli --verify-packet $packetPath
if ($LASTEXITCODE -ne 0) { throw 'Packet verification failed.' }
if (-not $Execute) { Write-Output 'Review only. No active receipt or measurement has been created.'; return }
if (-not (Test-Path -LiteralPath $plan.receiptPath)) { throw 'Explicit owner-approved V12 receipt must be activated separately.' }
if (Test-Path -LiteralPath (Join-Path $PSScriptRoot $plan.runId)) { throw 'Run exists. No retry.' }
1..3 | ForEach-Object {
  $resource = Get-CimInstance Win32_OperatingSystem
  $cpu = Get-CimInstance Win32_ComputerSystem
  $available = [math]::Floor($resource.FreePhysicalMemory / 1024)
  Write-Output "Advisory $_/3: RAM $available MiB; CPUs $($cpu.NumberOfLogicalProcessors)."
  if ($available -lt 2048 -or $cpu.NumberOfLogicalProcessors -lt 4) { throw 'Advisory failed; no measure invocation. No automatic retry.' }
  Start-Sleep -Seconds 2
}
$marker = Join-Path $PSScriptRoot 'manual-invocation.json'
$stream = [System.IO.File]::Open($marker, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
try { $bytes = [System.Text.Encoding]::UTF8.GetBytes('{"measureInvocations":1,"automaticRetry":false}'); $stream.Write($bytes,0,$bytes.Length); $stream.Flush($true) } finally { $stream.Dispose() }
Write-Output 'Starting ONE authorized 14-cell workload screen. Keep AC power connected and laptop idle. No retry.'
& node $cli --measure $packetPath $plan.packetSha256 $plan.receiptPath
$measureExit = $LASTEXITCODE
Write-Output "Measure exit: $measureExit. Preserve all evidence; do not retry."
if ($measureExit -ne 0) { throw 'Screen failed/incomplete. Stop for evidence review.' }
& node $cli --verify-run (Join-Path $PSScriptRoot $plan.runId)
if ($LASTEXITCODE -ne 0) { throw 'Saved evidence verification failed. Do not retry.' }
