param([switch]$Execute)
$ErrorActionPreference='Stop'
& (Join-Path $PSScriptRoot 'Run-WorkspaceRehearsal.ps1') -Phase 'Build' -Execute:$Execute
