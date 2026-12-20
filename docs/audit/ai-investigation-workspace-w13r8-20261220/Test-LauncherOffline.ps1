$ErrorActionPreference='Stop'
$taskFixtureTempRoot=[IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')+'\'
$taskOwnedFixtures=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
function Remove-OfflineFixtureDirectory([string]$Target){
 $taskResolved=[IO.Path]::GetFullPath($Target)
 if(-not $taskResolved.StartsWith($taskFixtureTempRoot,[StringComparison]::OrdinalIgnoreCase) -or -not $taskOwnedFixtures.Contains($taskResolved) -or [IO.Path]::GetFileName($taskResolved) -notmatch '^sf-(fake-run|fake-pg|pgutil-test)-[a-f0-9]{32}$'){throw 'OFFLINE_FIXTURE_PATH_NOT_OWNED'}
 if(Test-Path -LiteralPath $taskResolved){if((Get-Item -LiteralPath $taskResolved -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'OFFLINE_FIXTURE_REPARSE_REFUSED'};Remove-Item -LiteralPath $taskResolved -Recurse -Force}
}

$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$taskLauncher=Join-Path $PSScriptRoot 'Run-WorkspaceRehearsal.ps1'
$taskTokens=$null;$taskErrors=$null
$taskAst=[Management.Automation.Language.Parser]::ParseFile($taskLauncher,[ref]$taskTokens,[ref]$taskErrors)
if($taskErrors.Count -ne 0){throw 'POWERSHELL_PARSE_FAILED'}
foreach($name in @('Quote-Argument','Start-FailureCleanup','Invoke-WorkspacePhase','Remove-VerifiedTemporaryDirectory','Remove-VerifiedTempCluster','Invoke-PgUtility')){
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
$p=[pscustomobject]@{runId='investigation-workspace-w13r8-20261220-screen1'}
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
$run=Join-Path ([IO.Path]::GetTempPath()) ('sf-fake-run-'+[guid]::NewGuid().ToString('N'))
[void]$taskOwnedFixtures.Add([IO.Path]::GetFullPath($run))
New-Item -ItemType Directory -Path $run -ErrorAction Stop | Out-Null
$pgClusterRoot=Join-Path ([IO.Path]::GetTempPath()) ('sf-fake-pg-'+[guid]::NewGuid().ToString('N'))
[void]$taskOwnedFixtures.Add([IO.Path]::GetFullPath($pgClusterRoot))
$pgData=Join-Path $pgClusterRoot 'data'
$pgBin='C:\fake-pg'
$pgStarted=$false
$p=[pscustomobject]@{runId='investigation-workspace-w13r8-20261220-screen1';ports=[pscustomobject]@{postgres=55449}}
$taskPgCalls=@()
function Invoke-PgUtility([string]$Exe,[string[]]$PgArgs,[string]$Label,[int]$TimeoutSec){$script:taskPgCalls+=$Label}
try{$phaseName='rehearsal';Invoke-Expression $taskBody}finally{if(Test-Path -LiteralPath $pgClusterRoot){Remove-OfflineFixtureDirectory $pgClusterRoot};if(Test-Path -LiteralPath $run){Remove-OfflineFixtureDirectory $run}}
if($taskPgCalls.Count -ne 2 -or $taskPgCalls[0] -cne 'pg-init' -or $taskPgCalls[1] -cne 'pg-start'){throw 'HOST_PG_START_MISSING'}
if($taskSelections.Count -ne 1 -or $taskSelections[0] -cne 'runtime'){throw 'REHEARSAL_REBUILT_NEXT'}
$taskRaw=Get-Content -LiteralPath $taskLauncher -Raw
if(-not $taskRaw.Contains('$minRam=768;')){throw 'MIN_RAM_768_MISSING'}
if($taskRaw.Contains('[ValidateSet(''Build''')){throw 'BUILD_PHASE_NOT_ALLOWED'}
if(-not $taskRaw.Contains('AI_INVESTIGATION_WORKSPACE_W13R8')){throw 'OWNERSHIP_SCOPE_MISSING'}
$taskReviewIdx=$taskRaw.IndexOf('if(-not $Execute)')
$taskAdminIdx=$taskRaw.IndexOf('ELEVATED_ADMIN_SHELL_FORBIDDEN_ATTEMPT_UNUSED')
$taskConsumeIdx=$taskRaw.IndexOf('--consume')
if($taskAdminIdx -le $taskReviewIdx -or $taskAdminIdx -ge $taskConsumeIdx){throw 'NON_ADMIN_GUARD_MISSING_OR_MISORDERED'}
if(-not $taskRaw.Contains('pg-stop-host.json')){throw 'PG_STOP_PROOF_MISSING'}

$taskPgUtilAst=@($taskAst.FindAll({param($n)$n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Invoke-PgUtility'},$true))
if($taskPgUtilAst.Count -ne 1){throw 'PG_UTILITY_AST_MISSING'}
Invoke-Expression $taskPgUtilAst[0].Extent.Text
$taskPgTestRun=Join-Path ([IO.Path]::GetTempPath()) ('sf-pgutil-test-'+[guid]::NewGuid().ToString('N'))
[void]$taskOwnedFixtures.Add([IO.Path]::GetFullPath($taskPgTestRun))
New-Item -ItemType Directory -Path $taskPgTestRun -ErrorAction Stop | Out-Null
try{
 $run=$taskPgTestRun
 Invoke-PgUtility 'cmd.exe' @('/c','echo ok') 'echo-ok' 10
 $okRec=Get-Content -LiteralPath (Join-Path $taskPgTestRun 'echo-ok.process.json') -Raw | ConvertFrom-Json
 if($null -eq $okRec.code -or $okRec.code -ne 0){throw ('EXIT_CODE_0_FAILED:'+$okRec.code)}
 $taskNonZero=$false
 try{Invoke-PgUtility 'cmd.exe' @('/c','exit 7') 'exit-7' 10}catch{if($_.Exception.Message -notmatch 'PG_UTILITY_FAILED:exit-7:exit=7'){throw};$taskNonZero=$true}
 if(-not $taskNonZero){throw 'EXIT_CODE_7_NOT_CAUGHT'}
}finally{
 if(Test-Path -LiteralPath $taskPgTestRun){Remove-OfflineFixtureDirectory $taskPgTestRun}
}
$taskResult=@{fakeOnly=$true;nativeLoaded=$false;servicesStarted=$false;checks=16;passed=$true}
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'powershell-tests.json'),($taskResult|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
$taskResult|ConvertTo-Json -Compress
