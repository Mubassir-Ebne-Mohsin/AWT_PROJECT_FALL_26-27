[CmdletBinding()]
param([switch]$VerifyOnly,[switch]$CheckOnly)
$ErrorActionPreference='Stop'
if($VerifyOnly -and $CheckOnly){throw 'Choose VerifyOnly or CheckOnly.'}
$runner=Join-Path $PSScriptRoot 'run-authorized-diag-part-a-v3.mjs'
$expectedRunnerSha='49937f69b9939eebd695afac8534680be85ec951e0b37a57d68968157389cd0b'
if((Get-FileHash -LiteralPath $runner -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expectedRunnerSha){throw 'Launcher source changed; stop and return to Codex.'}
if($VerifyOnly){ & node --max-old-space-size=192 $runner --verify-only; exit $LASTEXITCODE }
& node --max-old-space-size=192 $runner --check-only
$eligibilityCode=$LASTEXITCODE
if($eligibilityCode -ne 0){Write-Host 'Stopped before diagnostic; attempt unused. Close unused apps and check again.';exit $eligibilityCode}
Add-Type -AssemblyName System.Windows.Forms
$ac=[string][System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus
if($ac -ne 'Online'){Write-Host "AC power must be Online; observed $ac. No diagnostic started.";exit 2}
if($CheckOnly){Write-Host 'Read-only eligibility checks passed; no diagnostic started.';exit 0}
Write-Host 'Running exactly one authorized Part A v3 Phase-1 diagnostic. Keep laptop plugged in and idle. Do not rerun a started diagnostic.'
& node --max-old-space-size=192 $runner --run
$diagnosticCode=$LASTEXITCODE
Write-Host "Diagnostic exit: $diagnosticCode. Preserve the output and return to Codex; no automatic retry."
exit $diagnosticCode
