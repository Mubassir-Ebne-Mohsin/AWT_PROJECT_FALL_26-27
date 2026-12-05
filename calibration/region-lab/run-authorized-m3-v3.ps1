param([switch]$VerifyEngineering, [switch]$VerifyPacket, [string]$VerifyRun)
$ErrorActionPreference = 'Stop'
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$entry = Join-Path $PSScriptRoot 'timing-feasibility-r2-m3-v3.mjs'
$engineering = 'calibration/region-lab/timing-r2-m3-engineering.v3.proposed.json'
$packet = 'calibration/region-lab/timing-r2-m3-measurement.v3.proposed.json'
Push-Location -LiteralPath $repoRoot
try {
    if ($VerifyEngineering) {
        & node --max-old-space-size=192 $entry --verify-engineering $engineering
    } elseif ($VerifyPacket) {
        & node --max-old-space-size=192 $entry --verify-packet $packet
    } elseif ($VerifyRun) {
        & node --max-old-space-size=192 $entry --verify-run $VerifyRun
    } else {
        # Fails closed unless approval.timing-r2-m3-v3.json and independently-reviewed V3 registration are active.
        # Compiles timing-r2-win32-highres-pacer-v1.exe once (/target:winexe, zero global OS timer changes)
        # and executes one 9-cell M3 V3 timing feasibility screen under unchanged R2 gates.
        & node --max-old-space-size=192 $entry --build-and-measure
    }
    $runExit = $LASTEXITCODE
} finally {
    Pop-Location
}
exit $runExit
