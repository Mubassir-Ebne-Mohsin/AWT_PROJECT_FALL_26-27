[CmdletBinding()]
param(
 [ValidatePattern('^[a-z0-9][a-z0-9-]{0,63}$')]
 [string]$RunId = ('stage8-v3-' + (Get-Date -Format 'yyyyMMdd-HHmmss')),
 [switch]$PreflightOnly
)
$ErrorActionPreference = 'Stop'
$labRoot = $PSScriptRoot
$cliPath = Join-Path $labRoot 'cli.mjs'
$protocolPath = Join-Path $labRoot 'protocol.v3.corrected.proposed.json'
if ((Get-FileHash -LiteralPath $protocolPath -Algorithm SHA256).Hash.ToLowerInvariant() -ne 'a6faddb9cf4fce7962e6952b64d53091d5f26221b000ed3d7d54db8cc8902eb9') { throw 'Exact approved v3 protocol changed. No execution.' }
$nodePath = (Get-Command node -ErrorAction Stop).Source
function Test-V3Gate {
 $lines = & $nodePath $cliPath v3 preflight
 if ($LASTEXITCODE -ne 0) { throw 'Preflight failed.' }
 $state = ($lines -join [Environment]::NewLine) | ConvertFrom-Json
 Write-Host ('Available RAM: {0:N0} MiB; required: 2048 MiB' -f $state.host.availableMiB)
 if (-not $state.executionGate.allowed) { foreach ($reason in $state.executionGate.reasons) { Write-Host $reason }; return $false }
 return $true
}
if (-not (Test-V3Gate)) { exit 2 }
if ($PreflightOnly) { Write-Host 'No build or campaign started.'; exit 0 }
foreach ($relative in @('runs','.runtime')) {
 if (Test-Path -LiteralPath (Join-Path (Join-Path $labRoot $relative) $RunId)) { throw 'Existing run ID; no retry or resume.' }
}
$repoRoot = (Resolve-Path -LiteralPath (Join-Path $labRoot '..\..')).Path
$backendRoot = Join-Path $repoRoot 'nest-boilerplate\nest-boilerplate'
$pnpmPath = (Get-Command pnpm.cmd -ErrorAction Stop).Source
Push-Location -LiteralPath $backendRoot
try { & $pnpmPath build; if ($LASTEXITCODE -ne 0) { throw 'Build failed; no campaign.' } } finally { Pop-Location }
if (-not (Test-V3Gate)) { exit 2 }
Write-Host 'One approved v3 attempt. Keep the laptop plugged in and idle; do not edit sources.'
& $nodePath $cliPath v3 campaign $RunId
$campaignExit = $LASTEXITCODE
$registration = Join-Path (Join-Path (Join-Path $labRoot 'runs') $RunId) 'registration.json'
if (Test-Path -LiteralPath $registration) {
 & $nodePath $cliPath v3 analyze $RunId
 $analysisExit = $LASTEXITCODE
 Write-Host ('Evidence: ' + (Split-Path -Parent $registration))
 if ($campaignExit -ne 0) { exit $campaignExit }
 exit $analysisExit
}
exit $campaignExit
