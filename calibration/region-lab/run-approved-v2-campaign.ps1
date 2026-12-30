[CmdletBinding()]
param(
    [ValidatePattern('^[a-z0-9][a-z0-9-]{0,63}$')]
    [string]$RunId = ('stage8-v2-' + (Get-Date -Format 'yyyyMMdd-HHmmss')),
    [switch]$PreflightOnly
)
$ErrorActionPreference = 'Stop'
$labRoot = $PSScriptRoot
$repoRoot = (Resolve-Path -LiteralPath (Join-Path $labRoot '..\..')).Path
$cliPath = Join-Path $labRoot 'cli.mjs'
$protocolPath = Join-Path $labRoot 'protocol.v2.proposed.json'
$expectedHash = '9167c08da87b48d4d87a223476c579de7ddafaaafa233fe632ca6117124db221'
if ((Get-FileHash -LiteralPath $protocolPath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expectedHash) {
    throw 'Approved protocol digest changed. No campaign started.'
}
$nodePath = (Get-Command node -ErrorAction Stop).Source
function Read-CampaignPreflight {
    $lines = & $nodePath $cliPath v2 preflight
    if ($LASTEXITCODE -ne 0) { throw 'Preflight command failed. No campaign started.' }
    $state = ($lines -join [Environment]::NewLine) | ConvertFrom-Json
    Write-Host ('Available RAM: {0:N0} MiB; required: 2048 MiB' -f $state.host.availableMiB)
    if (-not $state.executionGate.allowed) {
        foreach ($reason in $state.executionGate.reasons) { Write-Host $reason }
        return $false
    }
    return $true
}
if (-not (Read-CampaignPreflight)) { exit 2 }
if ($PreflightOnly) { Write-Host 'Preflight passed. No build or campaign started.'; exit 0 }
foreach ($relative in @('runs', '.runtime')) {
    if (Test-Path -LiteralPath (Join-Path (Join-Path $labRoot $relative) $RunId)) {
        throw 'Run ID already exists. Choose a fresh ID; no automatic retry/resume.'
    }
}
$backendRoot = Join-Path $repoRoot 'nest-boilerplate\nest-boilerplate'
$pnpmPath = (Get-Command pnpm.cmd -ErrorAction Stop).Source
Write-Host 'Building backend before source freeze. Keep this PowerShell window open.'
Push-Location -LiteralPath $backendRoot
try {
    & $pnpmPath build
    if ($LASTEXITCODE -ne 0) { throw 'Backend build failed. No campaign started.' }
} finally { Pop-Location }
# Build completion is not permission to bypass the fresh resource check.
if (-not (Read-CampaignPreflight)) { exit 2 }
Write-Host ('Starting approved campaign: ' + $RunId)
Write-Host 'Keep the laptop plugged in and otherwise idle. Do not edit project files.'
& $nodePath $cliPath v2 campaign $RunId
$campaignExit = $LASTEXITCODE
$registered = Join-Path (Join-Path (Join-Path $labRoot 'runs') $RunId) 'registration.json'
if (Test-Path -LiteralPath $registered) {
    # Replay retained evidence even after a failed or interrupted measurement attempt.
    & $nodePath $cliPath v2 analyze $RunId
    $analysisExit = $LASTEXITCODE
    Write-Host ('Evidence: ' + (Split-Path -Parent $registered))
    Write-Host ('Campaign exit: {0}; analysis exit: {1}. Stage8 needs result review.' -f $campaignExit, $analysisExit)
    if ($campaignExit -ne 0) { exit $campaignExit }
    exit $analysisExit
}
Write-Host 'No registration created; no automatic retry was attempted.'
exit $campaignExit
