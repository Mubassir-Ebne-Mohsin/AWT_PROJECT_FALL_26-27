param([string]$NodeExecutable,[string]$CaseDirectory,[string]$Fixture,[string]$Mode,[int]$Seconds=1)
$ErrorActionPreference='Stop'
$tokens=$null; $errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'Run-InvestigationIntegration.ps1'),[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'R2_SOURCE_INVALID'}
$fn=$ast.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Invoke-TaskProcess'},$true)
Invoke-Expression $fn.Extent.Text
$taskRun=$CaseDirectory; $taskNode=$NodeExecutable; $taskTempBase=[IO.Path]::GetTempPath().TrimEnd('\')
$taskTools=Split-Path -Parent $Fixture
$watch=[Diagnostics.Stopwatch]::StartNew()
$result=@{ code=$null; exception=$null; elapsedMs=0 }
try { $result.code=Invoke-TaskProcess $taskNode @('--max-old-space-size=64',$Fixture,$Mode,$CaseDirectory) ('case-'+$Mode) $Seconds }
catch { $result.exception=$_.Exception.Message }
$result.elapsedMs=$watch.Elapsed.TotalMilliseconds
$result | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $CaseDirectory 'driver-result.json') -Encoding ASCII
