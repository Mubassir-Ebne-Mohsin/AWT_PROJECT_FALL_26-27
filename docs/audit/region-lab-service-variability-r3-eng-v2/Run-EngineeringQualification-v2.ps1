param(
    [switch]$VerifyOnly,
    [switch]$Execute
)
$ErrorActionPreference = 'Stop'

# Standalone Region Lab Calibration Pilot R3-v2 Engineering Qualification Launcher (screen2)
# STATUS: INACTIVE SOURCE ONLY. Do NOT activate or execute without separate exact owner approval.
# Supports -VerifyOnly (read-only hash/structure check) or -Execute (fails closed on inactive receipt).
# NOTE: Frozen timing-r2-win32-job-broker-v5.exe only launches power-status-v2.exe inside a Win32 Job Object.
# OS-level Job containment for node.exe fixture-worker remains a documented owner decision before -Execute.

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$packetPath = Join-Path $PSScriptRoot 'packet.json'
$receiptPath = Join-Path $PSScriptRoot 'approval.engineering.json'
$attemptPath = Join-Path $PSScriptRoot 'attempt.engineering.json'
$verifierPath = Join-Path $repoRoot 'calibration\region-lab\pilots\service-variability-r3-eng\verifier.mjs'
$adapterPath = Join-Path $repoRoot 'calibration\region-lab\pilots\service-variability-r3-eng-v2\runtime-adapter.mjs'

if ($VerifyOnly -and $Execute) {
    throw 'SPECIFY_ONLY_ONE_MODE:VerifyOnly_or_Execute'
}
if (-not $VerifyOnly -and -not $Execute) {
    $VerifyOnly = $true
}

if (-not (Test-Path -LiteralPath $packetPath)) { throw 'PACKET_MISSING' }
if (-not (Test-Path -LiteralPath $receiptPath)) { throw 'RECEIPT_MISSING' }
if (-not (Test-Path -LiteralPath $verifierPath)) { throw 'VERIFIER_MISSING' }
if (-not (Test-Path -LiteralPath $adapterPath)) { throw 'RUNTIME_ADAPTER_MISSING' }

$packetHash = (Get-FileHash -LiteralPath $packetPath -Algorithm SHA256).Hash.ToLowerInvariant()
$receipt = Get-Content -LiteralPath $receiptPath -Raw | ConvertFrom-Json

if ($VerifyOnly) {
    $packetJson = Get-Content -LiteralPath $packetPath -Raw | ConvertFrom-Json
    Write-Output (ConvertTo-Json -Compress @{
        mode = 'verify-only'
        packetId = $packetJson.packetId
        packetSha256 = $packetHash
        version = $packetJson.version
        receiptAuthorized = [bool]$receipt.authorized
        physicalExecutionAuthorized = [bool]$receipt.physicalExecutionAuthorized
        attemptsAuthorized = [int]$receipt.attemptsAuthorized
        attemptExists = (Test-Path -LiteralPath $attemptPath)
        physicalProcessesStarted = 0
    })
    exit 0
}

# -Execute strictly fails closed unless owner separately activated exact receipt.
if ($receipt.authorized -ne $true -or $receipt.physicalExecutionAuthorized -ne $true -or $receipt.attemptsAuthorized -ne 1) {
    throw 'RECEIPT_NOT_AUTHORIZED:engineering_execution_blocked'
}
if ($receipt.packetSha256 -ne $packetHash) {
    throw 'RECEIPT_PACKET_MISMATCH'
}
if ($receipt.automaticRetry -ne $false) {
    throw 'AUTOMATIC_RETRY_FORBIDDEN'
}
if (Test-Path -LiteralPath $attemptPath) {
    throw 'ATTEMPT_ALREADY_CONSUMED_NO_RETRY'
}

throw 'NODE_WORKER_OS_CONTAINMENT_DECISION_REQUIRED_BEFORE_PHYSICAL_EXECUTION'
