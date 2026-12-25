param(
    [switch]$VerifyOnly,
    [switch]$Execute
)
$ErrorActionPreference = 'Stop'

# Standalone Region Lab Calibration Pilot R3 Engineering Qualification Launcher
# STATUS: INACTIVE SOURCE ONLY. Do NOT activate or execute without separate exact owner approval.
# Supports -VerifyOnly (read-only hash/structure check) or -Execute (fails closed on inactive receipt).
# No automatic retry, no Docker/PG/Redis/browser, no AI/external calls, no native compilation.

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$packetPath = Join-Path $PSScriptRoot 'packet.json'
$receiptPath = Join-Path $PSScriptRoot 'approval.engineering.json'
$attemptPath = Join-Path $PSScriptRoot 'attempt.engineering.json'
$verifierPath = Join-Path $repoRoot 'calibration\region-lab\pilots\service-variability-r3-eng\verifier.mjs'

if ($VerifyOnly -and $Execute) {
    throw 'SPECIFY_ONLY_ONE_MODE:VerifyOnly_or_Execute'
}
if (-not $VerifyOnly -and -not $Execute) {
    $VerifyOnly = $true
}

if (-not (Test-Path -LiteralPath $packetPath)) { throw 'PACKET_MISSING' }
if (-not (Test-Path -LiteralPath $receiptPath)) { throw 'RECEIPT_MISSING' }
if (-not (Test-Path -LiteralPath $verifierPath)) { throw 'VERIFIER_MISSING' }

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

# Physical execution runtime adapter is intentionally gated behind separate authorization after packet review.
throw 'PHYSICAL_RUNTIME_ADAPTER_NOT_WIRED_FOR_INACTIVE_PACKET'
