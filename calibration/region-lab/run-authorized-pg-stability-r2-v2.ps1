param([switch]$VerifyPacket, [string]$VerifyRun)
$ErrorActionPreference = 'Stop'
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$entry = Join-Path $PSScriptRoot 'postgres-stability-r2-v2.mjs'
$packet = 'calibration/region-lab/postgres-stability-r2.v2.proposed.json'
Push-Location -LiteralPath $repoRoot
try {
    if ($VerifyPacket) {
        & node --max-old-space-size=192 $entry --verify-packet $packet
    } elseif ($VerifyRun) {
        & node --max-old-space-size=192 $entry --verify-run $VerifyRun
    } else {
        # Fails closed unless approval.postgres-stability-r2-v2.json and independently-reviewed R2 registration are active.
        # Runs one fixed 18-cell PostgreSQL stability diagnostic using the 3 already-frozen M3 V3 native binaries
        # (zero recompilation, zero global OS timer changes, disposable local PostgreSQL cluster on 127.0.0.1:55470).
        & node --max-old-space-size=192 $entry --measure
    }
    $runExit = $LASTEXITCODE
} finally {
    Pop-Location
}
exit $runExit
