param([switch]$Execute)
$ErrorActionPreference = 'Stop'
$proposalDirectory = $PSScriptRoot
$repository = (Resolve-Path -LiteralPath (Join-Path $proposalDirectory '../../..')).Path
$packetPath = Join-Path $proposalDirectory 'runtime-qualification.proposed.json'
$planPath = Join-Path $proposalDirectory 'activation-plan.proposed.json'
$packet = Get-Content -LiteralPath $packetPath -Raw | ConvertFrom-Json
$plan = Get-Content -LiteralPath $planPath -Raw | ConvertFrom-Json
$packetHash = (Get-FileHash -LiteralPath $packetPath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($packetHash -ne $plan.packetSha256 -or $packet.runId -ne $plan.runId) { throw 'Exact packet/plan mismatch.' }
$nodePath = $packet.node.path
if ((Get-FileHash -LiteralPath $nodePath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $packet.node.sha256) { throw 'Pinned Node binary changed.' }
$cliPath = Join-Path $repository 'calibration/region-lab/stage9-qualification/bootstrap-cli-v10.mjs'
& $nodePath '--max-old-space-size=192' $cliPath '--verify-packet' $packetPath
if ($LASTEXITCODE -ne 0) { throw 'Packet verification failed.' }
if (-not $Execute) { Write-Output 'Read-only packet check only. No receipt activation or native execution.'; return }
# -Execute does not grant authority: an exact, separately owner-authorized ACTIVE receipt is mandatory.
if (-not (Test-Path -LiteralPath $plan.activeReceiptPath -PathType Leaf)) { throw 'No separately authorized active receipt. Stop.' }
$receipt = Get-Content -LiteralPath $plan.activeReceiptPath -Raw | ConvertFrom-Json
if ($receipt.status -ne 'ACTIVE' -or $receipt.packetSha256 -ne $packetHash) { throw 'Exact active owner receipt required.' }
if (-not (Test-Path -LiteralPath $plan.outputRoot)) { New-Item -ItemType Directory -Path $plan.outputRoot | Out-Null }
& $nodePath '--max-old-space-size=192' $cliPath '--measure' $packetPath $packetHash $plan.activeReceiptPath $plan.outputRoot
$screenExit = $LASTEXITCODE
if ($screenExit -ne 0) { throw "Screen failed or was inconclusive (exit $screenExit). Attempt is consumed. Do not retry." }
$runDirectory = Join-Path $plan.outputRoot $packet.runId
& $nodePath '--max-old-space-size=192' $cliPath '--verify-run' $runDirectory
if ($LASTEXITCODE -ne 0) { throw 'Saved run verification failed. Do not retry.' }
