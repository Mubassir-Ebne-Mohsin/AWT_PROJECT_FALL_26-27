param([string]$NodeExecutable,[string]$CaseDirectory, [string]$Fixture)
$ErrorActionPreference='Stop'
$tokens=$null; $errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'original-launcher.ps1'),[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'LEGACY_SOURCE_INVALID'}
$fn=$ast.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Invoke-TaskProcess'},$true)
Invoke-Expression $fn.Extent.Text
$taskRun=$CaseDirectory; $taskNode=$NodeExecutable; $taskTempBase=[IO.Path]::GetTempPath().TrimEnd('\')
Invoke-TaskProcess $taskNode @('--max-old-space-size=64',$Fixture,'parent',$CaseDirectory) 'legacy-parent' 1 | Out-Null
@{ returned=$true } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $CaseDirectory 'returned.json') -Encoding ASCII
