$ErrorActionPreference='Stop'
$tokens=$null;$errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseFile('C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\docs\audit\s9-m6-inv03-v3-20261213\Run-M6BackendAndContainment.ps1',[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'Parser error'}
$source=$ast.Extent.Text;$start=$source.IndexOf(' $compiler=Start-OwnedProcess');$end=$source.IndexOf(' $out=Join-Path $runDir',$start)
if($start -lt 0 -or $end -le $start){throw 'Compiler block not found'}
$reviewDirectory=$PSScriptRoot
$block=$source.Substring($start,$end-$start).Replace('$PSScriptRoot','$reviewDirectory')
$compiled='OFFLINE_FAKE_OUTPUT';$node='FAKE_NODE';$repository=$PSScriptRoot;$runDir=$PSScriptRoot
function Start-OwnedProcess {
 $p=New-Object PSObject -Property @{ExitCode=0}
 $p | Add-Member ScriptMethod WaitForExit {
  if($args.Count -eq 0){return}
  $script:waitRequests+=,@{waitMs=$args[0];remainingBudgetMs=($script:deadline-[DateTime]::UtcNow).TotalMilliseconds}
  return ($script:mode -eq 'budget')
 }
 $p | Add-Member ScriptMethod Kill {$script:rootKilled=$true}
 return $p
}
$script:mode='budget';$script:deadline=[DateTime]::UtcNow.AddSeconds(5);$script:waitRequests=@();$script:rootKilled=$false
Invoke-Expression $block
$budget=@{requestedWaitMs=$waitRequests[0].waitMs;remainingBudgetMs=$waitRequests[0].remainingBudgetMs;waitExceedsOriginalBudget=($waitRequests[0].waitMs -gt $waitRequests[0].remainingBudgetMs)}
if(-not $budget.waitExceedsOriginalBudget){throw 'Expected unbounded wait not reproduced'}
$script:mode='timeout';$script:deadline=[DateTime]::UtcNow.AddSeconds(900);$script:waitRequests=@();$script:rootKilled=$false;$script:compilerDescendantAlive=$true
$failure=$null;try{Invoke-Expression $block}catch{$failure=$_.Exception.Message}
$topTry=@($ast.EndBlock.Statements | Where-Object {$_ -is [System.Management.Automation.Language.TryStatementAst]})[0]
$owned=@{};$intended=@{};$names=@();$script:savedTeardown=$null
function Start-FailureCleanup {}
function Remove-Owned {throw 'No containers should be touched'}
function Get-NetTCPConnection {return $null}
function Save-Json {param($name,$value) if($name -eq 'teardown.json'){$script:savedTeardown=$value}}
$finallyBody=($topTry.Finally.Statements | ForEach-Object {$_.Extent.Text}) -join [Environment]::NewLine
Invoke-Expression $finallyBody
$tree=@{rootKilled=$rootKilled;compilerDescendantStillAlive=$compilerDescendantAlive;failure=$failure;teardownRecordedZeroContainers=($savedTeardown.remainingOwnedContainers -eq 0);teardownClaimsOwnershipReconciled=$savedTeardown.ownershipReconciled;hostDescendantAccountingPresent=($savedTeardown.ContainsKey('hostDescendantsVerifiedEmpty'))}
if(-not $tree.rootKilled -or -not $tree.compilerDescendantStillAlive){throw 'Fake tree case not reproduced'}
[ordered]@{scope='EXACT_SOURCE_BLOCKS_WITH_PROCESS_AND_CONTAINER_FAKES';realChildProcessesStarted=$false;physicalExecution=$false;originalBudgetCase=$budget;compilerTimeoutCase=$tree} | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $PSScriptRoot 'compiler-probes.json') -Encoding UTF8
