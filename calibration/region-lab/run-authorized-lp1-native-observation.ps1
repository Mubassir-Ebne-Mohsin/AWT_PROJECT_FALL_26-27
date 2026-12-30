param([switch]$VerifyEngineering,[switch]$VerifyEvidence)
$ErrorActionPreference = 'Stop'
if ($VerifyEngineering -and $VerifyEvidence) { throw 'Choose only one verification mode' }
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$entry = Join-Path $PSScriptRoot 'timing-feasibility-r2-lp1-native.mjs'
Push-Location -LiteralPath $repoRoot
try {
    if ($VerifyEngineering) {
        & node --max-old-space-size=192 $entry --verify-engineering 'calibration/region-lab/lp1-native-engineering.v3.proposed.json'
    } elseif ($VerifyEvidence) {
        & node --max-old-space-size=192 $entry --verify 'docs/audit/region-lab-calibration-2026-11-28/lp1-native-observation-1'
    } else {
        # The CLI rejects pending registration before any native spawn or output creation.
        # Do not add a separate native preflight, retry, process kill or marker reset here.
        & node --max-old-space-size=192 $entry --run
    }
    $runExit = $LASTEXITCODE
} finally {
    Pop-Location
}
exit $runExit
