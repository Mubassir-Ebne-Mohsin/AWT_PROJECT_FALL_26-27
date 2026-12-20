$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$taskLauncher=Join-Path $PSScriptRoot 'Run-WorkspaceRehearsal.ps1'
$taskTokens=$null;$taskErrors=$null
$taskAst=[Management.Automation.Language.Parser]::ParseFile($taskLauncher,[ref]$taskTokens,[ref]$taskErrors)
if($taskErrors.Count -ne 0){throw 'POWERSHELL_PARSE_FAILED'}
foreach($name in @('Quote-Argument','Start-FailureCleanup','Invoke-WorkspacePhase','Remove-VerifiedTemporaryDirectory','Remove-VerifiedTempCluster')){
 $found=@($taskAst.FindAll({param($n)$n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$true))
 if($found.Count -ne 1){throw ('HELPER_MISSING:'+ $name)}
 Invoke-Expression $found[0].Extent.Text
}
if((Quote-Argument 'x y') -cne '"x y"'){throw 'QUOTING_FAILED'}
if((Quote-Argument '') -cne '""'){throw 'EMPTY_ARGUMENT_LOST'}
$phasePolicy=[pscustomobject]@{cleanupMs=30000}
$cleanupMode=$false;$cleanupDeadline=[DateTime]::UtcNow.AddMinutes(1)
Start-FailureCleanup
$taskFirst=$cleanupDeadline
Start-FailureCleanup
if($taskFirst -ne $cleanupDeadline){throw 'CLEANUP_DEADLINE_RENEWED'}
$cleanupMode=$false;$taskStopped=$false;$taskCalls=0
$node='fake-node';$taskTools='C:\fake';$run='C:\fake\owned'
$p=[pscustomobject]@{runId='investigation-workspace-w13r4-20261220-screen1'}
function Start-OwnedProcess {return [pscustomobject]@{Id=100}}
function Wait-OwnedProcess {$script:taskCalls++;return ($script:taskCalls -gt 1)}
function Find-HostRecord {return @{Cutoff=[DateTime]::UtcNow.AddSeconds(-1)}}
function Stop-OwnedProcess {$script:taskStopped=$true}
function Join-OwnedProcess {return 0}
$taskRejected=$false
try{Invoke-WorkspacePhase 'fake' 'fake.cjs' @() 1000}catch{if($_.Exception.Message -notmatch 'HOST_PHASE_DEADLINE'){throw};$taskRejected=$true}
if(-not $taskRejected -or -not $taskStopped){throw 'EXPIRED_PHASE_NOT_STOPPED'}
$taskRejected=$false
try{Remove-VerifiedTemporaryDirectory 'source'}catch{if($_.Exception.Message -notmatch 'TEMP_TARGET_NOT_DECLARED'){throw};$taskRejected=$true}
if(-not $taskRejected){throw 'NON_TEMP_REMOVAL_ALLOWED'}
$taskRejected=$false
try{Remove-VerifiedTempCluster 'other-cluster'}catch{if($_.Exception.Message -notmatch 'TEMP_CLUSTER_NOT_DECLARED'){throw};$taskRejected=$true}
if(-not $taskRejected){throw 'UNOWNED_CLUSTER_REMOVAL_ALLOWED'}
$taskSelections=@()
function Invoke-WorkspacePhase([string]$Label,[string]$Script,[string[]]$TaskArguments,[int]$LimitMs){$script:taskSelections+= $Label}
$taskTry=@($taskAst.FindAll({param($n)$n -is [Management.Automation.Language.TryStatementAst] -and $n.Body.Extent.Text.Contains('One separately authorized REHEARSAL using the verified W13 build.')},$true))
if($taskTry.Count -ne 1){throw 'PHASE_DISPATCH_BLOCK_MISSING'}
$taskBody=($taskTry[0].Body.Statements|ForEach-Object{$_.Extent.Text}) -join [Environment]::NewLine
$phaseName='rehearsal';Invoke-Expression $taskBody
if($taskSelections.Count -ne 1 -or $taskSelections[0] -cne 'runtime'){throw 'REHEARSAL_REBUILT_NEXT'}
$taskRaw=Get-Content -LiteralPath $taskLauncher -Raw
if(-not $taskRaw.Contains('$minRam=768;')){throw 'MIN_RAM_768_MISSING'}
if($taskRaw.Contains('[ValidateSet(''Build''')){throw 'BUILD_PHASE_NOT_ALLOWED'}
if(-not $taskRaw.Contains('AI_INVESTIGATION_WORKSPACE_W13R4')){throw 'OWNERSHIP_SCOPE_MISSING'}
$taskReviewIdx=$taskRaw.IndexOf('if(-not $Execute)')
$taskAdminIdx=$taskRaw.IndexOf('ELEVATED_ADMIN_SHELL_FORBIDDEN_ATTEMPT_UNUSED')
$taskConsumeIdx=$taskRaw.IndexOf('--consume')
if($taskAdminIdx -le $taskReviewIdx -or $taskAdminIdx -ge $taskConsumeIdx){throw 'NON_ADMIN_GUARD_MISSING_OR_MISORDERED'}
$taskResult=@{fakeOnly=$true;nativeLoaded=$false;servicesStarted=$false;checks=13;passed=$true}
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'powershell-tests.json'),($taskResult|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
$taskResult|ConvertTo-Json -Compress
