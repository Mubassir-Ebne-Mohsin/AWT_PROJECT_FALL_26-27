param([switch]$Execute)
$ErrorActionPreference = 'Stop'
$repository = 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
Set-Location -LiteralPath $repository
$packetPath = Join-Path $PSScriptRoot 'acceptance-campaign.proposed.json'
$plan = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'activation-plan.proposed.json') -Raw | ConvertFrom-Json
if ((Get-FileHash -LiteralPath $packetPath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $plan.packetSha256) { throw 'Packet hash changed.' }
$packet = Get-Content -LiteralPath $packetPath -Raw | ConvertFrom-Json
$cli = Join-Path $repository 'calibration\region-lab\acceptance-v22\cli.mjs'
if ($packet.parentCli.path -cne $cli) { throw 'V22 parent entry changed.' }
if ((Get-FileHash -LiteralPath $cli -Algorithm SHA256).Hash.ToLowerInvariant() -ne $packet.parentCli.sha256) { throw 'V22 CLI hash changed.' }
$node = $packet.node.path
if ((Get-FileHash -LiteralPath $node -Algorithm SHA256).Hash.ToLowerInvariant() -ne $packet.node.sha256) { throw 'Pinned Node hash changed.' }
& $node $cli --verify-packet $packetPath
if ($LASTEXITCODE -ne 0) { throw 'Packet verification failed.' }
if (-not $Execute) { Write-Output 'Review only. No host query, activation, native execution or attempt.'; return }
if (-not (Test-Path -LiteralPath $plan.receiptPath)) { throw 'Explicit owner-approved V22-bound receipt must be activated separately.' }
if (Test-Path -LiteralPath $packet.outputRoot) { throw 'Run exists. No retry.' }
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
Write-Output 'Starting ONE separately authorized V22 14-cell controlled-extension acceptance campaign. Keep AC connected and laptop idle. No retry.'
& $node $cli --measure $packetPath $plan.packetSha256 $plan.receiptPath
$measureExit = $LASTEXITCODE
Write-Output "Measure exit: $measureExit. Preserve all evidence; do not retry."
if ($measureExit -ne 0) { throw 'Campaign failed/incomplete. Stop for evidence review.' }
& $node $cli --verify-run $packet.outputRoot
if ($LASTEXITCODE -ne 0) { throw 'Saved evidence verification failed. Do not retry.' }
