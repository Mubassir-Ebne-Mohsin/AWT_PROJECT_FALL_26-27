param([switch]$VerifyPacket, [switch]$VerifyRun)
$ErrorActionPreference = 'Stop'
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$entry = Join-Path $PSScriptRoot 'timing-feasibility-r2-m3-timer-diag-v1.mjs'
$packet = 'calibration/region-lab/m3-timer-diag-1.proposed.json'
$outDir = 'docs/audit/region-lab-calibration-2026-11-28/m3-timer-diag-1'
Push-Location -LiteralPath $repoRoot
try {
    if ($VerifyPacket) {
        & node --max-old-space-size=192 $entry --verify-packet $packet
    } elseif ($VerifyRun) {
        & node --max-old-space-size=192 $entry --verify-run $outDir
    } else {
        # Fails closed if approval.m3-timer-diag-1.json is absent or mismatched.
        # Zero global Windows timer/power setting changes, zero R2 workload, zero R2 ledger touch.
        & node --max-old-space-size=192 $entry --build-and-run $packet
    }
    $runExit = $LASTEXITCODE
} finally {
    Pop-Location
}
exit $runExit
