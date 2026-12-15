param([switch]$Execute)
$ErrorActionPreference = 'Stop'
$packageDirectory = $PSScriptRoot
$repository = (Resolve-Path -LiteralPath (Join-Path $packageDirectory '../../..')).Path
$packetPath = Join-Path $packageDirectory 'runtime-qualification.proposed.json'
$planPath = Join-Path $packageDirectory 'activation-plan.proposed.json'
$packet = Get-Content -LiteralPath $packetPath -Raw | ConvertFrom-Json
$plan = Get-Content -LiteralPath $planPath -Raw | ConvertFrom-Json
$packetHash = (Get-FileHash -LiteralPath $packetPath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($packetHash -ne $plan.packetSha256 -or $packet.runId -ne $plan.runId) { throw 'Exact packet/plan mismatch.' }
$nodePath = $packet.node.path
if ((Get-FileHash -LiteralPath $nodePath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $packet.node.sha256) { throw 'Pinned Node binary changed.' }
$cliPath = Join-Path $repository 'calibration/region-lab/stage9-qualification/bootstrap-cli-v10.mjs'
& $nodePath '--max-old-space-size=192' $cliPath '--verify-packet' $packetPath
if ($LASTEXITCODE -ne 0) { throw 'Packet verification failed. No native entry requested.' }

# Advisory checks happen outside the measured process and do not consume its ledger.
# They do not replace or relax the frozen embedded checks, which can still fail and consume the attempt.
$sampleCount = 1
if ($Execute) { $sampleCount = 3 }
for ($sampleIndex = 1; $sampleIndex -le $sampleCount; $sampleIndex++) {
    $operatingSystem = Get-CimInstance -ClassName Win32_OperatingSystem
    $availableMiB = [math]::Floor($operatingSystem.FreePhysicalMemory / 1024)
    $logicalCpus = [Environment]::ProcessorCount
    Write-Output ("Advisory {0}/{1}: RAM {2} MiB (minimum 2048); CPUs {3} (minimum 4)." -f $sampleIndex, $sampleCount, $availableMiB, $logicalCpus)
    if ($availableMiB -lt 2048 -or $logicalCpus -lt 4) { throw 'Resource advisory failed BEFORE measure invocation. No new measured attempt consumed. Close unused apps and check again manually.' }
    if ($sampleIndex -lt $sampleCount) { Start-Sleep -Seconds 2 }
}
if (-not $Execute) { Write-Output 'Read-only checks only. No receipt activation or native execution. Plug into AC before the separately authorized run.'; return }

if (-not (Test-Path -LiteralPath $plan.activeReceiptPath -PathType Leaf)) { throw 'Fresh exact owner authorization and active receipt required. The old consumed receipt cannot be reused.' }
$receipt = Get-Content -LiteralPath $plan.activeReceiptPath -Raw | ConvertFrom-Json
if ($receipt.status -ne 'ACTIVE' -or $receipt.mode -ne 'PHYSICAL' -or $receipt.packetSha256 -ne $packetHash -or $receipt.runId -ne $packet.runId -or $receipt.attemptsAuthorized -ne 1) { throw 'Exact fresh active receipt mismatch.' }
$runDirectory = Join-Path $plan.outputRoot $packet.runId
if (Test-Path -LiteralPath $runDirectory) { throw 'This registration was already consumed. Do not retry or remove its ledger.' }
$markerPath = Join-Path $packageDirectory 'standalone-measure-invocation.json'
$markerBytes = [Text.Encoding]::UTF8.GetBytes((@{ runId = $packet.runId; packetSha256 = $packetHash; measureInvocations = 1; automaticRetry = $false } | ConvertTo-Json -Compress))
$markerStream = [IO.File]::Open($markerPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
try { $markerStream.Write($markerBytes, 0, $markerBytes.Length) } finally { $markerStream.Dispose() }
if (-not (Test-Path -LiteralPath $plan.outputRoot)) { New-Item -ItemType Directory -Path $plan.outputRoot | Out-Null }
Write-Output 'Starting the single authorized measure invocation. Keep AC power connected and leave the laptop idle. No retry.'
& $nodePath '--max-old-space-size=192' $cliPath '--measure' $packetPath $packetHash $plan.activeReceiptPath $plan.outputRoot *>&1 | Tee-Object -LiteralPath (Join-Path $packageDirectory 'standalone-screen.log')
$measureExit = $LASTEXITCODE
Write-Output ("Measure exit: {0}. Evidence: {1}" -f $measureExit, $runDirectory)
if ($measureExit -ne 0) { throw 'Measure failed or was inconclusive. Invocation is spent; check the ledger/evidence and do not retry.' }
& $nodePath '--max-old-space-size=192' $cliPath '--verify-run' $runDirectory *>&1 | Tee-Object -LiteralPath (Join-Path $packageDirectory 'standalone-verification.log')
if ($LASTEXITCODE -ne 0) { throw 'Saved-run verification failed. Preserve evidence and do not retry.' }
Write-Output 'Screen and saved-run verification completed. Preserve the output for Codex review; Stage 9 is not automatically complete.'
