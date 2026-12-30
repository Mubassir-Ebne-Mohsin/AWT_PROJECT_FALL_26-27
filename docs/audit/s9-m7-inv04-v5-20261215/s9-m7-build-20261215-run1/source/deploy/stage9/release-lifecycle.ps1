param([string]$Repository)
$ErrorActionPreference='Stop'
$repository=[IO.Path]::GetFullPath($Repository)
$source=Get-Content -LiteralPath (Join-Path $repository 'deploy/stage9/Run-Release.ps1') -Raw
$tokens=$null;$parseErrors=$null
$ast=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$tokens,[ref]$parseErrors)
if($parseErrors.Count){throw 'PS5_PARSE_FAILED'}
if(-not $source.Contains('IsPathRooted($Packet)')){throw 'RELATIVE_PACKET_RESOLUTION_MISSING'}
$functions=@($ast.FindAll({param($a) $a -is [Management.Automation.Language.FunctionDefinitionAst]},$true))
foreach($name in @('Quote-Argument','Start-FailureCleanup','Get-BoundedPhaseMs')){
 $found=@($functions | Where-Object {$_.Name -ceq $name})
 if($found.Count -ne 1){throw "Missing release helper $name"}
 Invoke-Expression $found[0].Extent.Text
}
. (Join-Path $repository 'docs/audit/s9-m6-inv03-v9-20261215/HostTrees.ps1')
$p=@{host=@{cleanupMs=120000}}
$deadline=[DateTime]::UtcNow.AddMilliseconds(1080000);$cleanupMode=$false;$cleanupDeadline=$deadline
if((Quote-Argument '') -cne '""'){throw 'EMPTY_ARG_LOST'}
if((Quote-Argument 'plain') -cne 'plain'){throw 'PLAIN_ARG_CHANGED'}
$script:failResume=$false
$script:HostTreeFactory={param($image,$line,$cwd,$stdout,$stderr,$cutoff)
 $dur=[math]::Floor(([DateTime]::new($cutoff,[DateTimeKind]::Utc)-[DateTime]::UtcNow).TotalMilliseconds)
 if($dur -lt 1 -or $dur -gt 900000){throw 'Invalid owned launch'}
 $t=[pscustomobject]@{Id=100;RootExited=$false;ActiveProcesses=1;TimedOut=$false;ExitCode=0;Closed=$false;Killed=$false;Resumed=$false}
 $t | Add-Member ScriptMethod Resume {if($script:hostTrees.Count -lt 1){throw 'NOT_REGISTERED_BEFORE_RESUME'};if($script:failResume){throw 'EXPECTED_RESUME_FAILURE'};$this.Resumed=$true}
 $t | Add-Member ScriptMethod WaitForExit {param($ms) return $this.RootExited}
 $t | Add-Member ScriptMethod Kill {$this.Killed=$true;$this.RootExited=$true;$this.ActiveProcesses=0}
 $t | Add-Member ScriptMethod CloseVerified {if(-not $this.RootExited -or $this.ActiveProcesses -ne 0){throw 'PREMATURE_CLOSE'};$this.Closed=$true}
 return $t
}
# Regression for INV-04 V4 failure: raw 1080000 ms launch must be rejected by the frozen DLL's 900000 ms cap!
$exceedRejected=$false
try{$null=Start-OwnedProcess 'C:\fake\node.exe' @() $repository 'fake-over-900s' -PhaseMs 1080000}catch{if($_.Exception.Message -notmatch 'Invalid owned launch'){throw};$exceedRejected=$true}
if(-not $exceedRejected){throw 'OVER_900S_NOT_REJECTED'}
# Bounded INV-04 5-phase caps (init/api/web/proxy/finalize) must all pass under 18-min deadline and stay <= 900000 ms!
foreach($cap in @(120000,720000,720000,240000,60000)){
 $b=Get-BoundedPhaseMs $cap
 if($b -lt 1 -or $b -gt 900000 -or $b -gt $cap){throw 'BOUNDED_PHASE_OUT_OF_RANGE'}
 $tp=Start-OwnedProcess 'C:\fake\node.exe' @('','argument with space') $repository ('fake-phase-'+$cap) -PhaseMs $b
 if(-not $tp.Resumed){throw 'NOT_RESUMED'}
 $tp.RootExited=$true;$tp.ActiveProcesses=0
 if((Join-OwnedProcess $tp) -ne 0 -or -not $tp.Closed){throw 'NORMAL_JOIN_FAILED'}
}
# Remaining deadline strictly caps a phase even when cap is larger
$deadline=[DateTime]::UtcNow.AddMilliseconds(5000)
$bSmall=Get-BoundedPhaseMs 540000
if($bSmall -gt 5000 -or $bSmall -lt 1){throw 'REMAINING_DEADLINE_NOT_CAPPED'}
$deadline=[DateTime]::UtcNow.AddSeconds(30)
$script:failResume=$true;$caught=$false
try{$null=Start-OwnedProcess 'C:\fake\node.exe' @() $repository 'fake-resume-failure' -PhaseMs 20000}catch{if($_.Exception.Message -notmatch 'EXPECTED_RESUME_FAILURE'){throw};$caught=$true}
if(-not $caught){throw 'RESUME_FAILURE_NOT_EXERCISED'}
$errors=@(Clear-OwnedHostTrees)
if($errors.Count -ne 0){throw 'FAKE_CLEANUP_FAILED'}
$initial=$cleanupDeadline;Start-FailureCleanup
if($cleanupDeadline -ne $initial){throw 'CLEANUP_DEADLINE_RENEWED'}
$proof=Get-HostTreeProof
if(-not $proof.hostDescendantsVerifiedEmpty -or $proof.records.Count -ne 6){throw 'HOST_PROOF_FAILED'}
@{fakeOnly=$true;nativeLoaded=$false;processExecuted=$false;checks=13;passed=$true} | ConvertTo-Json -Compress
