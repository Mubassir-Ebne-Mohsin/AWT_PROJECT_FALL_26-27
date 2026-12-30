param([switch]$VerifyPacket)
$ErrorActionPreference = 'Stop'
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$entry = Join-Path $PSScriptRoot 'timing-feasibility-r2-stage-b-v8.mjs'
$packet = 'calibration/region-lab/timing-feasibility-r2-stage-b-v8.proposed.json'
Push-Location -LiteralPath $repoRoot
try {
    if ($VerifyPacket) {
        & node --max-old-space-size=192 $entry --verify-packet $packet
    } else {
        # The CLI fails closed if approval.timing-feasibility-r2-stage-b-v8.json is absent or mismatched.
        # No automatic retry, silent rebuild, process kill, or Stage C execution is performed here.
        & node --max-old-space-size=192 $entry --build-and-validate $packet
    }
    $runExit = $LASTEXITCODE
} finally {
    Pop-Location
}
exit $runExit
