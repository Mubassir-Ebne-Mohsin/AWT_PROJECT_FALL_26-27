[CmdletBinding()]
param([switch]$VerifyOnly,[switch]$CheckOnly)
$ErrorActionPreference='Stop'
if($VerifyOnly -and $CheckOnly){throw 'Choose VerifyOnly or CheckOnly.'}
$runner=Join-Path $PSScriptRoot 'run-authorized-diag-part-a-v3-run2.mjs'
if((Get-FileHash -LiteralPath $runner -Algorithm SHA256).Hash.ToLowerInvariant() -ne '4a21d44f1e6fb36ebc7f8c3ff9d4bd75009320e99408bd2857f2c99d6939d359'){throw 'Run2 launcher changed; return to Codex.'}
if($VerifyOnly){& node --max-old-space-size=192 $runner --verify-only;exit $LASTEXITCODE}
& node --max-old-space-size=192 $runner --check-only
$checkCode=$LASTEXITCODE
if($checkCode -ne 0){Write-Host 'Blocked before diagnostic; attempt unused. No automatic retry.';exit $checkCode}
Add-Type -AssemblyName System.Windows.Forms
$ac=[string][System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus
if($ac -ne 'Online'){Write-Host "AC must be Online; observed $ac. Diagnostic not started.";exit 2}
if($CheckOnly){Write-Host 'Read-only eligibility checks passed. No diagnostic started.';exit 0}
Write-Host 'Run2: one approved Phase-1 diagnostic only. Keep AC connected and laptop idle. Never rerun after the diagnostic starts.'
& node --max-old-space-size=192 $runner --run
$runCode=$LASTEXITCODE
Write-Host "Run2 exit: $runCode. Preserve saved evidence and return to Codex. No automatic retry."
exit $runCode
