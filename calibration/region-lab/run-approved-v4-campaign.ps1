[CmdletBinding()]
param(
 [ValidatePattern('^[a-z0-9][a-z0-9-]{0,63}$')]
 [string]$RunId = ('stage8-v4-' + (Get-Date -Format 'yyyyMMdd-HHmmss')),
 [switch]$PreflightOnly
)
$ErrorActionPreference = 'Stop'
$labRoot = $PSScriptRoot
$cliPath = Join-Path $labRoot 'cli.mjs'
$protocolPath = Join-Path $labRoot 'protocol.v4.proposed.json'
if ((Get-FileHash -LiteralPath $protocolPath -Algorithm SHA256).Hash.ToLowerInvariant() -ne '7b2a97f7cac4e3ec62cd6eb24cee2a4037825e99d0b4218c7235d333659f3694') { throw 'Exact approved v4 protocol changed; no execution.' }
$nodePath = (Get-Command node -ErrorAction Stop).Source
function Test-V4Gate {
 $lines = & $nodePath $cliPath v4 preflight
 if ($LASTEXITCODE -ne 0) { throw 'V4 preflight failed.' }
 $state = ($lines -join [Environment]::NewLine) | ConvertFrom-Json
 Write-Host ('Available RAM: {0:N0} MiB; required: 2048 MiB' -f $state.host.availableMiB)
 if (-not $state.executionGate.allowed) { foreach ($reason in $state.executionGate.reasons) { Write-Host $reason }; return $false }
 return $true
}
if (-not (Test-V4Gate)) { exit 2 }
if ($PreflightOnly) { Write-Host 'No build or campaign started.'; exit 0 }
foreach ($relative in @('runs','.runtime')) {
 if (Test-Path -LiteralPath (Join-Path (Join-Path $labRoot $relative) $RunId)) { throw 'Existing run ID; no retry or resume.' }
}
$repoRoot = (Resolve-Path -LiteralPath (Join-Path $labRoot '..\..')).Path
$backendRoot = Join-Path $repoRoot 'nest-boilerplate\nest-boilerplate'
$pnpmPath = (Get-Command pnpm.cmd -ErrorAction Stop).Source
Push-Location -LiteralPath $backendRoot
try { & $pnpmPath build; if ($LASTEXITCODE -ne 0) { throw 'Build failed; no campaign.' } } finally { Pop-Location }
if (-not (Test-V4Gate)) { exit 2 }
Write-Host 'One separately authorized v4 attempt. Keep the laptop plugged in and idle; do not edit sources.'
& $nodePath $cliPath v4 campaign $RunId
$campaignExit = $LASTEXITCODE
$registration = Join-Path (Join-Path (Join-Path $labRoot 'runs') $RunId) 'registration.json'
if (Test-Path -LiteralPath $registration) {
 & $nodePath $cliPath v4 analyze $RunId
 $analysisExit = $LASTEXITCODE
 Write-Host ('Evidence: ' + (Split-Path -Parent $registration))
 if ($campaignExit -ne 0) { exit $campaignExit }
 exit $analysisExit
}
exit $campaignExit
