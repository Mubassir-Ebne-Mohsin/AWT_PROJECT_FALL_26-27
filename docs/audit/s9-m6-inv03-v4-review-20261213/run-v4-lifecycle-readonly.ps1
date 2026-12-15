param([string]$OutputDirectory,[ValidateSet('none','R6','R7-root-only','R7-register','R7-proof')][string]$Fault='none')
$ErrorActionPreference='Stop'
trap {Write-Error ('LIFECYCLE_REGRESSION_FAILED:'+ $_.Exception.Message) -ErrorAction Continue;exit 1}
$resolved=[IO.Path]::GetFullPath($OutputDirectory);$allowed=[IO.Path]::GetFullPath('C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\docs\audit\s9-m6-inv03-v4-review-20261213\lifecycle-runs')+[IO.Path]::DirectorySeparatorChar
if(-not $resolved.StartsWith($allowed,[StringComparison]::OrdinalIgnoreCase) -or (Test-Path -LiteralPath $resolved)){throw 'Reused or outside-scope test output'}
$null=New-Item -ItemType Directory -Path $resolved
$script:checks=0
function Check($value,[string]$name){if(-not $value){throw ('LIFECYCLE_REGRESSION_FAILED:'+ $name)};$script:checks++}
function Must-Throw([scriptblock]$call,[string]$name){$threw=$false;try{& $call}catch{$threw=$true};Check $threw $name}
$tokens=$null;$errors=$null;$ast=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\docs\audit\s9-m6-inv03-v4-20261213' 'Run-M6BackendAndContainment.ps1'),[ref]$tokens,[ref]$errors)
Check ($errors.Count -eq 0) 'launcher syntax'
# Reuse exact unchanged guard functions; no launcher body is evaluated.
$prior=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path (Split-Path 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\docs\audit\s9-m6-inv03-v4-20261213' -Parent) 's9-m6-inv03-v3-20261213\Run-M6BackendAndContainment.ps1'),[ref]$tokens,[ref]$errors)
foreach($name in @('Quote-Argument','Save-Json','Start-FailureCleanup','Inspect-Owned','Find-IntendedIds','Create-Owned','Remove-Owned')){
 $f=$ast.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name},$true)[0]
 $before=$prior.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name},$true)[0]
 Check ($f.Extent.Text.Replace("\r",'') -ceq $before.Extent.Text.Replace("\r",'')) ('preserved legacy guard '+$name)
 Invoke-Expression $f.Extent.Text
}
$hostSource=[IO.File]::ReadAllText((Join-Path 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\docs\audit\s9-m6-inv03-v4-20261213' 'HostTrees.ps1'))
if($Fault -eq 'R6'){$hostSource=$hostSource.Replace('$cutoff=if($cleanupMode){$cleanupDeadline}else{$deadline}','$cutoff=[DateTime]::UtcNow.AddSeconds(900)')}
if($Fault -eq 'R7-root-only'){$hostSource=$hostSource.Replace('$tree.Kill()','$tree.KillRootOnly()')}
if($Fault -eq 'R7-register'){$hostSource=$hostSource.Replace('$script:hostTrees.Add($record) # Registered before Resume; native membership was atomic at CreateProcess.','').Replace('$tree.Resume()','$tree.Resume();$script:hostTrees.Add($record)')}
if($Fault -eq 'R7-proof'){$hostSource=$hostSource.Replace('hostDescendantsVerifiedEmpty=(@($records | Where-Object {-not $_.verified -or -not $_.rootExited -or $_.activeProcesses -ne 0}).Count -eq 0)','hostDescendantsVerifiedEmpty=$true')}
Invoke-Expression $hostSource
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
$script:HostTreeFactory={param($image,$line,$cwd,$out,$err,$cutoffTicks) $script:spawnCount++;$script:lastCutoffTicks=$cutoffTicks;return (New-FakeTree)}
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
# Resolve only the fake read fault so test cleanup can continue.
$t.Mode='stall';Stop-OwnedProcess $t
$script:mode='stuck';$t=Start-OwnedProcess 'C:\fake\node.exe' @() 'C:\fake' 'stuck-descendant'
Must-Throw {Stop-OwnedProcess $t} 'stuck descendant join fails'
Check (-not (Find-HostRecord $t).Verified -and -not (Get-HostTreeProof).hostDescendantsVerifiedEmpty) 'stuck descendant blocks successful proof'
$t.Mode='stall';Stop-OwnedProcess $t
$before=$hostTrees.Count;$savedFactory=$HostTreeFactory;$script:HostTreeFactory=$null
Must-Throw {Start-OwnedProcess 'C:\fake\node.exe' @() 'C:\fake' 'no-factory'} 'unsafe process fallback forbidden'
Check ($hostTrees.Count -eq $before) 'missing factory cannot launch'
Must-Throw {Initialize-HostTreeFactory @{frozen=$false;qualified=$false}} 'unbuilt native library not loaded'
$script:HostTreeFactory=$savedFactory
$native=[IO.File]::ReadAllText((Join-Path 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\docs\audit\s9-m6-inv03-v4-20261213' 'OwnedHostTree.cs'))
Check ($native.Contains('Attribute(attrs,0x2000D') -and $native.Contains('LimitFlags=0x2000') -and $native.Contains('0x08000000')) 'native source atomic membership, kill-on-close, hidden-window contracts'
Check ($native.Contains('cutoffUtcTicks') -and $native.Contains('TerminateJobObject(tree.job,124)')) 'native source absolute cutoff and independent watchdog'
Check (-not $ast.Extent.Text.Contains('.WaitForExit(240000)') -and -not $ast.Extent.Text.Contains('$p.Kill()') -and $ast.Extent.Text.Contains('hostDescendantsVerifiedEmpty')) 'launcher has no wrapper-only termination or uncapped compiler wait'
[ordered]@{passed=$script:checks;fault=$Fault;nativeLoaded=$false;nativeCompiled=$false;realChildrenStarted=$false;physicalExecution=$false;allTreesVerified=(Get-HostTreeProof).hostDescendantsVerifiedEmpty;scope='INJECTED_NATIVE_JOB_AND_PROCESS_MODEL_ONLY'} | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $resolved 'result.json') -Encoding UTF8
Write-Output ('LIFECYCLE REGRESSIONS PASS: '+$script:checks)
