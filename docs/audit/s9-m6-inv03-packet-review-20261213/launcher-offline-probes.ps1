$ErrorActionPreference='Stop'
$tokens=$null;$errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseFile('C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\docs\audit\s9-m6-backend-containment-prep-20261213\Run-M6BackendAndContainment.ps1',[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'Syntax errors'}
$runDir=$PSScriptRoot
foreach($name in @('Quote-Argument','Save-Json')){$fn=$ast.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name},$true)[0];Invoke-Expression $fn.Extent.Text}
$line=(@('redis-server','--save','','--appendonly','no') | ForEach-Object {Quote-Argument $_}) -join ' '
Save-Json 'db-stopped-reproducer.json' @{stopped=$true;id='offline-no-container'}
$assignments=$ast.FindAll({param($n) $n -is [System.Management.Automation.Language.AssignmentStatementAst] -and $n.Left.Extent.Text -eq '$cleanupMode'},$true)
[ordered]@{powershellVersion=$PSVersionTable.PSVersion.ToString();argumentLine=$line;emptyArgumentPreserved=$line.Contains('""');cleanupModeAssignments=@($assignments | ForEach-Object {$_.Extent.Text});cleanupModeEnabled=(@($assignments | Where-Object {$_.Right.Extent.Text -eq '$true'}).Count -gt 0);syntaxErrors=$errors.Count;liveServicesStarted=$false} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $PSScriptRoot 'launcher-probes.json') -Encoding UTF8
