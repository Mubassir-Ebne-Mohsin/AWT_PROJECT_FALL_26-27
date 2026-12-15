param([string]$OutputDirectory,[ValidateSet('none','R6','R7-root-only','R7-register','R7-proof','V5-F1','V5-F2')][string]$Fault='none')
$ErrorActionPreference='Stop'
trap {Write-Error ('LIFECYCLE_REGRESSION_FAILED:'+ $_.Exception.Message) -ErrorAction Continue;exit 1}
$resolved=[IO.Path]::GetFullPath($OutputDirectory);$allowed=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'lifecycle-output'))+[IO.Path]::DirectorySeparatorChar
if(-not $resolved.StartsWith($allowed,[StringComparison]::OrdinalIgnoreCase) -or (Test-Path -LiteralPath $resolved)){throw 'Reused or outside-scope test output'}
$null=New-Item -ItemType Directory -Path $resolved
$script:checks=0
function Check($value,[string]$name){if(-not $value){throw ('LIFECYCLE_REGRESSION_FAILED:'+ $name)};$script:checks++}
function Must-Throw([scriptblock]$call,[string]$name){$threw=$false;try{& $call}catch{$threw=$true};Check $threw $name}
$tokens=$null;$errors=$null;$ast=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'Run-M6BackendAndContainment.ps1'),[ref]$tokens,[ref]$errors)
Check ($errors.Count -eq 0) 'launcher syntax'
# Reuse exact unchanged legacy guard functions; no launcher body is evaluated.
$prior=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path (Split-Path $PSScriptRoot -Parent) 's9-m6-inv03-v3-20261213\Run-M6BackendAndContainment.ps1'),[ref]$tokens,[ref]$errors)
foreach($name in @('Quote-Argument','Save-Json','Start-FailureCleanup','Inspect-Owned','Find-IntendedIds','Create-Owned','Remove-Owned')){
 $f=$ast.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name},$true)[0]
 $before=$prior.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name},$true)[0]
 Check ($f.Extent.Text.Replace("`r",'') -ceq $before.Extent.Text.Replace("`r",'')) ('preserved legacy guard '+$name)
 Invoke-Expression $f.Extent.Text
}
foreach($name in @('Assert-WorkloadBudget','Invoke-DockerCode','Invoke-Docker','Wait-OwnedPostgresReady','Wait-OutageObserved')){
 $f=$ast.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name},$true)[0]
 $txt=$f.Extent.Text
 if($Fault -eq 'V5-F1' -and $name -eq 'Wait-OwnedPostgresReady'){
  $txt='function Wait-OwnedPostgresReady([string]$ContainerId,[int]$MaxAttempts=30,[int]$PollSleepMs=1000){for($i=0;$i -lt $MaxAttempts;$i++){try{$null=Invoke-Docker -DockerArgs @(''exec'',$ContainerId,''pg_isready'',''-U'',''sf_s9_m6'',''-d'',''postgres'');return}catch{Start-Sleep -Milliseconds 10}};throw ''Isolated PG readiness failed''}'
 }
 Invoke-Expression $txt
}
$hostSource=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'HostTrees.ps1'))
if($Fault -eq 'R6'){$hostSource=$hostSource.Replace('$cutoff=if($cleanupMode){$cleanupDeadline}else{$deadline}','$cutoff=[DateTime]::UtcNow.AddSeconds(900)')}
if($Fault -eq 'R7-root-only'){$hostSource=$hostSource.Replace('$tree.Kill()','$tree.KillRootOnly()')}
if($Fault -eq 'R7-register'){$hostSource=$hostSource.Replace('$script:hostTrees.Add($record) # Registered before Resume; native membership was atomic at CreateProcess.','').Replace('$tree.Resume()','$tree.Resume();$script:hostTrees.Add($record)')}
if($Fault -eq 'R7-proof'){$hostSource=$hostSource.Replace('hostDescendantsVerifiedEmpty=(@($records | Where-Object {-not $_.verified -or -not $_.rootExited -or $_.activeProcesses -ne 0}).Count -eq 0)','hostDescendantsVerifiedEmpty=$true')}
Invoke-Expression $hostSource
$script:runDir=$resolved;$script:repository='C:\fake';$script:docker='C:\fake\docker.exe';$script:commandIndex=0
$script:cleanupMode=$false;$script:deadline=[DateTime]::UtcNow.AddSeconds(900);$script:cleanupDeadline=$deadline;$script:mode='complete';$script:spawnCount=0;$script:lastCutoffTicks=0;$script:waits=@()
function New-FakeTree {
 $t=New-Object PSObject -Property @{Id=($script:spawnCount+100);RootExited=$false;ActiveProcesses=2;TimedOut=$false;Closed=$false;Killed=$false;ExitCode=0;Mode=$script:mode}
 $t | Add-Member ScriptProperty HasExited {return ($this.RootExited -and $this.ActiveProcesses -eq 0)}
 $t | Add-Member ScriptMethod Resume {Check (@($script:hostTrees | Where-Object {[object]::ReferenceEquals($_.Tree,$this)}).Count -eq 1) 'registered before resume';if($this.Mode -eq 'resume-fails'){throw 'Injected resume failure'}}
 $t | Add-Member ScriptMethod WaitForExit {param($ms) $script:waits+=,$ms;if($ms -lt 1){throw 'Unbounded/invalid wait'};if($this.Mode -eq 'unknown'){throw 'Injected accounting failure'};if($this.Mode -eq 'complete'){$this.RootExited=$true;$this.ActiveProcesses=0};return $this.HasExited}
 $t | Add-Member ScriptMethod Kill {$this.Killed=$true;if($this.Mode -eq 'stuck'){return};$this.RootExited=$true;$this.ActiveProcesses=0}
 $t | Add-Member ScriptMethod KillRootOnly {$this.Killed=$true;$this.RootExited=$true}
 $t | Add-Member ScriptMethod CloseVerified {if(-not $this.HasExited){throw 'Closing live tree'};$this.Closed=$true}
 return $t
}
$script:HostTreeFactory={param($image,$line,$cwd,$out,$err,$cutoffTicks) $script:spawnCount++;$script:lastCutoffTicks=$cutoffTicks;if($out -and $out.StartsWith($resolved)){[IO.File]::WriteAllText($out,'ok',(New-Object System.Text.UTF8Encoding($false)));[IO.File]::WriteAllText($err,'',(New-Object System.Text.UTF8Encoding($false)))};return (New-FakeTree)}
$script:deadline=[DateTime]::UtcNow.AddSeconds(5)
$t=Start-OwnedProcess 'C:\fake\node.exe' @('fake.js') 'C:\fake' 'fake-compile' -PhaseMs 240000
$r=Find-HostRecord $t
Check ($r.Cutoff -le $deadline -and $lastCutoffTicks -eq $r.Cutoff.Ticks) 'compiler original absolute cutoff forwarded without extension'
Check ((Join-OwnedProcess $t) -eq 0 -and $r.Verified -and $t.Closed) 'successful root and descendants joined before close'
Check (($waits | Measure-Object -Maximum).Maximum -le 500) 'bounded wait slices'
$script:deadline=[DateTime]::UtcNow.AddMilliseconds(-1);$before=$spawnCount
Must-Throw {Start-OwnedProcess 'C:\fake\node.exe' @() 'C:\fake' 'expired' -PhaseMs 240000} 'zero-budget spawn refused'
Check ($spawnCount -eq $before) 'expired cutoff starts no process'
$script:deadline=[DateTime]::UtcNow.AddSeconds(900);$script:mode='complete'
$t=Start-OwnedProcess 'C:\fake\node.exe' @() 'C:\fake' 'phase-limit' -PhaseMs 1000
Check (((Find-HostRecord $t).Cutoff-[DateTime]::UtcNow).TotalMilliseconds -le 1000) 'phase budget not reset to invocation budget'
$null=Join-OwnedProcess $t
$script:mode='root-only';$t=Start-OwnedProcess 'C:\fake\node.exe' @() 'C:\fake' 'jest-root-exit'
$t.RootExited=$true;$t.ActiveProcesses=1
Check (-not (Wait-OwnedProcess $t 1)) 'root exit cannot impersonate tree completion'
Must-Throw {Confirm-HostEmpty $t 'completed'} 'root-only proof rejected'
Stop-OwnedProcess $t
Check ($t.Killed -and $t.Closed -and (Find-HostRecord $t).Verified -and $t.ActiveProcesses -eq 0) 'Jest descendant killed and joined'
$script:cleanupMode=$false;$script:deadline=[DateTime]::UtcNow.AddSeconds(900);$script:cleanupDeadline=$deadline;$script:mode='stall'
$t=Start-OwnedProcess 'C:\fake\node.exe' @() 'C:\fake' 'compiler-timeout' -PhaseMs 240000
(Find-HostRecord $t).Cutoff=[DateTime]::UtcNow.AddMilliseconds(-1)
Must-Throw {Join-OwnedProcess $t} 'compiler cutoff failure returned'
Check ($t.Killed -and $t.Closed -and (Find-HostRecord $t).Verified) 'compiler timeout cleans entire fake tree'
$script:mode='resume-fails';$before=$hostTrees.Count
Must-Throw {Start-OwnedProcess 'C:\fake\node.exe' @() 'C:\fake' 'resume-fails'} 'resume failure propagated'
Check ($hostTrees.Count -eq $before+1 -and -not $hostTrees[$before].Verified) 'failed resume remains registered for cleanup'
$errors=@(Clear-OwnedHostTrees)
Check ($errors.Count -eq 0 -and $hostTrees[$before].Verified) 'interrupted launch reconciled in global cleanup'
$script:mode='root-only';$t=Start-OwnedProcess 'C:\fake\node.exe' @() 'C:\fake' 'parent-interruption';$t.RootExited=$true
Check (-not (Get-HostTreeProof).hostDescendantsVerifiedEmpty) 'unjoined host tree blocks teardown success'
$errors=@(Clear-OwnedHostTrees)
Check ($errors.Count -eq 0 -and $t.Killed -and (Get-HostTreeProof).hostDescendantsVerifiedEmpty) 'parent interruption modeled with owned global cleanup'
$script:mode='unknown';$t=Start-OwnedProcess 'C:\fake\node.exe' @() 'C:\fake' 'unknown-accounting'
Must-Throw {Stop-OwnedProcess $t} 'unknown accounting remains failure'
Check ($t.Killed -and -not (Find-HostRecord $t).Verified -and -not (Get-HostTreeProof).hostDescendantsVerifiedEmpty) 'accounting failure still attempts kill and never fabricates empty'
$t.Mode='stall';Stop-OwnedProcess $t
$script:mode='stuck';$t=Start-OwnedProcess 'C:\fake\node.exe' @() 'C:\fake' 'stuck-descendant'
Must-Throw {Stop-OwnedProcess $t} 'stuck descendant join fails'
Check (-not (Find-HostRecord $t).Verified -and -not (Get-HostTreeProof).hostDescendantsVerifiedEmpty) 'stuck descendant blocks successful proof'
$t.Mode='stall';Stop-OwnedProcess $t
# --- V5-F1A/B/C regressions: pg_isready timeout must NEVER swallow deadline or renew workload into cleanupMode; expired deadline fails fast; outage wait capped ---
$savedFactory=$script:HostTreeFactory
$script:cleanupMode=$false;$script:deadline=[DateTime]::UtcNow.AddMilliseconds(80);$script:cleanupDeadline=$script:deadline
$script:pgAttempt=0
$script:HostTreeFactory={
 param($image,$line,$cwd,$out,$err,$cutoffTicks)
 $script:pgAttempt++
 if($out -and $out.StartsWith($resolved)){[IO.File]::WriteAllText($out,'accepting',(New-Object System.Text.UTF8Encoding($false)));[IO.File]::WriteAllText($err,'',(New-Object System.Text.UTF8Encoding($false)))}
 $ft=New-Object PSObject -Property @{Id=(500+$script:pgAttempt);RootExited=$false;ActiveProcesses=1;TimedOut=$false;Closed=$false;Killed=$false;ExitCode=0;No=$script:pgAttempt}
 $ft | Add-Member ScriptProperty HasExited {return ($this.RootExited -and $this.ActiveProcesses -eq 0)}
 $ft | Add-Member ScriptMethod Resume { }
 $ft | Add-Member ScriptMethod WaitForExit {param($ms) if($this.No -eq 1 -and -not $this.Killed){Start-Sleep -Milliseconds 120;return $false};$this.RootExited=$true;$this.ActiveProcesses=0;return $true}
 $ft | Add-Member ScriptMethod Kill {$this.Killed=$true;$this.RootExited=$true;$this.ActiveProcesses=0}
 $ft | Add-Member ScriptMethod CloseVerified {if(-not $this.HasExited){throw 'Live'};$this.Closed=$true}
 return $ft
}
Must-Throw {Wait-OwnedPostgresReady ('a'*64) 5 10} 'V5-F1A pg_isready timeout propagates and never renews workload into cleanupMode'
Check ($script:pgAttempt -eq 1) 'V5-F1A no second pg_isready call launched after timeout latched cleanupMode'
Must-Throw {Assert-WorkloadBudget} 'V5-F1A workload refused after cleanupMode latched'
$script:cleanupMode=$false;$script:deadline=[DateTime]::UtcNow.AddMilliseconds(-5);$script:cleanupDeadline=$script:deadline;$t0=[DateTime]::UtcNow
Must-Throw {Wait-OwnedPostgresReady ('a'*64) 30 1000} 'V5-F1B expired deadline fails immediately without 30s sleep'
Check (([DateTime]::UtcNow - $t0).TotalMilliseconds -lt 500) 'V5-F1B expired deadline returned fast (<500ms)'
$script:cleanupMode=$false;$script:deadline=[DateTime]::UtcNow.AddMilliseconds(60);$script:cleanupDeadline=$script:deadline;$t1=[DateTime]::UtcNow
Must-Throw {Wait-OutageObserved (Join-Path $resolved 'never-written.json') 20} 'V5-F1C db-outage wait capped by original deadline'
Check (([DateTime]::UtcNow - $t1).TotalMilliseconds -lt 500) 'V5-F1C db-outage wait stopped at original deadline (<500ms)'
# --- V5-F2 regression: finally block second Clear-OwnedHostTrees pass reaps cleanup-phase Resume() failure ---
$script:HostTreeFactory=$savedFactory
$script:cleanupMode=$false;$script:deadline=[DateTime]::UtcNow.AddSeconds(60);$script:cleanupDeadline=$script:deadline
$script:names=@('stressforge-s9-m6-run1-pg');$script:nonce='v5-probe';$script:owned=@{};$script:intended=@{'stressforge-s9-m6-run1-pg'=@{id=$null;createUncertain=$true;removed=$false}}
$script:mode='resume-fails';$f2Before=$script:hostTrees.Count
$finallyText=$ast.FindAll({param($n) $n -is [System.Management.Automation.Language.TryStatementAst] -and $n.Finally -and $n.Finally.Extent.Text.Contains('Remove-Owned')},$true)[0].Finally.Extent.Text
Check (($finallyText -split 'Clear-OwnedHostTrees').Count -ge 3) 'V5-F2 finally executes Clear-OwnedHostTrees both before and after Remove-Owned'
Start-FailureCleanup
$ce=@(Clear-OwnedHostTrees)
foreach($nm in $script:names){try{Remove-Owned $nm}catch{$ce+=$_.Exception.Message}}
if($Fault -ne 'V5-F2'){$ce+=@(Clear-OwnedHostTrees)}
$f2Tree=$script:hostTrees[$f2Before].Tree
Check ($f2Tree.Killed -and $f2Tree.Closed -and $script:hostTrees[$f2Before].Verified) 'V5-F2 cleanup-phase failed Resume tree killed and verified closed'
# --- V5-F3 regression: Run-Jest finally catches HasExited accounting failure and still calls Stop-OwnedProcess ---
$script:cleanupMode=$false;$script:deadline=[DateTime]::UtcNow.AddSeconds(60);$script:cleanupDeadline=$script:deadline;$script:mode='unknown'
$f3Tree=Start-OwnedProcess 'C:\fake\node.exe' @() 'C:\fake' 'f3-accounting-finally'
$exited=$false;try{$exited=$f3Tree.HasExited}catch{$exited=$false}
Must-Throw {if(-not $exited){Stop-OwnedProcess $f3Tree}} 'V5-F3 Run-Jest finally invokes Stop-OwnedProcess even when HasExited throws'
Check ($f3Tree.Killed) 'V5-F3 accounting-failure tree was killed in Run-Jest finally'
$f3Tree.Mode='stall';Stop-OwnedProcess $f3Tree
$before=$hostTrees.Count;$script:HostTreeFactory=$null
Must-Throw {Start-OwnedProcess 'C:\fake\node.exe' @() 'C:\fake' 'no-factory'} 'unsafe process fallback forbidden'
Check ($hostTrees.Count -eq $before) 'missing factory cannot launch'
Must-Throw {Initialize-HostTreeFactory @{frozen=$false;qualified=$false}} 'unbuilt native library not loaded'
$script:HostTreeFactory=$savedFactory
$native=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'OwnedHostTree.cs'))
Check ($native.Contains('Attribute(attrs,0x2000D') -and $native.Contains('LimitFlags=0x2000') -and $native.Contains('0x08000000')) 'native source atomic membership, kill-on-close, hidden-window contracts'
Check ($native.Contains('cutoffUtcTicks') -and $native.Contains('TerminateJobObject(tree.job,124)')) 'native source absolute cutoff and independent watchdog'
Check ($native.Contains('disposed||resumed||timedOut||Stopwatch.GetTimestamp()>=cutoff') -and $native.Contains('!ValidRooted(output)') -and $native.Contains('bytes.ToInt64()<=0')) 'V5-F3 native Resume timedOut guard, rooted stdio validation, and attribute size guard'
Check (-not $ast.Extent.Text.Contains('.WaitForExit(240000)') -and -not $ast.Extent.Text.Contains('$p.Kill()') -and $ast.Extent.Text.Contains('hostDescendantsVerifiedEmpty') -and $ast.Extent.Text.Contains('Wait-OwnedPostgresReady')) 'launcher has no wrapper-only termination, uncapped compiler wait, or swallowing pg_isready loop'
[ordered]@{passed=$script:checks;fault=$Fault;nativeLoaded=$false;nativeCompiled=$false;realChildrenStarted=$false;physicalExecution=$false;allTreesVerified=(Get-HostTreeProof).hostDescendantsVerifiedEmpty;scope='INJECTED_NATIVE_JOB_AND_PROCESS_MODEL_ONLY'} | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $resolved 'result.json') -Encoding UTF8
Write-Output ('LIFECYCLE REGRESSIONS PASS: '+$script:checks)
