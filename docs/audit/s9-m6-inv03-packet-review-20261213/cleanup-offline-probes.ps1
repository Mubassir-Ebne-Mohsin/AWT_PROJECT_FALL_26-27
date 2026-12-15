$ErrorActionPreference='Stop'
$tokens=$null;$errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseFile('C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\docs\audit\s9-m6-backend-containment-prep-20261213\Run-M6BackendAndContainment.ps1',[ref]$tokens,[ref]$errors)
$fn=$ast.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Invoke-Docker'},$true)[0];Invoke-Expression $fn.Extent.Text
$script:killed=$false;$script:commandIndex=0;$runDir=$PSScriptRoot;$repository=$PSScriptRoot;$docker='OFFLINE_FAKE';$deadline=[DateTime]::UtcNow.AddSeconds(-10);$cleanupDeadline=[DateTime]::UtcNow.AddSeconds(120);$cleanupMode=$false
function Start-OwnedProcess {param($File,$Arguments,$WorkingDirectory,$Prefix) $p=New-Object PSObject;$p | Add-Member ScriptMethod WaitForExit {return $false};$p | Add-Member ScriptMethod Kill {$script:killed=$true};return $p}
$failure=$null;try{$null=Invoke-Docker -DockerArgs @('inspect','offline-owned-id')}catch{$failure=$_.Exception.Message}
$expired=@{cleanupDeadlineStillFuture=([DateTime]::UtcNow -lt $cleanupDeadline);cleanupMode=$cleanupMode;killedFakeClient=$killed;failure=$failure}
$fn=$ast.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Create-Owned'},$true)[0];Invoke-Expression $fn.Extent.Text
$script:owned=@{};$script:simulatedDaemonCreated=$false;$nonce='offline-label'
function Invoke-Docker {param($DockerArgs) $script:simulatedDaemonCreated=$true;throw 'SIMULATED_CREATE_REPLY_LOST_AFTER_DAEMON_COMMIT'}
function Inspect-Owned {throw 'Unexpected inspect'}
$createFailure=$null;try{$null=Create-Owned 'offline-owned-name' @('offline-image')}catch{$createFailure=$_.Exception.Message}
[ordered]@{scope='OFFLINE_FUNCTION_FAKES_ONLY';realProcessesOrContainersStarted=$false;expiredBudgetCleanup=$expired;lostCreateReply=@{daemonCreated=$simulatedDaemonCreated;trackedIds=$owned.Count;failure=$createFailure}} | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $PSScriptRoot 'cleanup-probes.json') -Encoding UTF8
