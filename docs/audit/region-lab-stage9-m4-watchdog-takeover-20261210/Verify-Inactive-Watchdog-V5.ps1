# Read/hash-only verification. No native, preflight, workload, activation or measurement.
$ErrorActionPreference = 'Stop'
$watchdogReviewRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
Push-Location -LiteralPath $watchdogReviewRoot
try {
    & node (Join-Path $PSScriptRoot 'verify-inactive-v5.cjs') --verify
    if ($LASTEXITCODE -ne 0) { throw 'Inactive source packet verification failed; stop.' }
} finally { Pop-Location }
