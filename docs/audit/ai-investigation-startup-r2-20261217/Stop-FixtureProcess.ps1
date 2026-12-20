param([string]$NodeExecutable,[int]$OwnedProcessId,[string]$CaseDirectory,[string]$Fixture)
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'regressions'))
$resolved=[IO.Path]::GetFullPath($CaseDirectory)
if(-not $resolved.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'FIXTURE_DIRECTORY_OUTSIDE_SCOPE'}
$observed=Get-CimInstance Win32_Process -Filter ('ProcessId='+$OwnedProcessId)
if($observed){
  if($observed.ExecutablePath -ne $NodeExecutable -or -not $observed.CommandLine.Contains($Fixture) -or -not $observed.CommandLine.Contains($CaseDirectory)){throw 'FIXTURE_IDENTITY_MISMATCH'}
  Stop-Process -Id $OwnedProcessId -Force
  $remaining=Get-Process -Id $OwnedProcessId -ErrorAction SilentlyContinue
  if($remaining -and -not $remaining.WaitForExit(2000)){throw 'FIXTURE_STOP_UNVERIFIED'}
}
