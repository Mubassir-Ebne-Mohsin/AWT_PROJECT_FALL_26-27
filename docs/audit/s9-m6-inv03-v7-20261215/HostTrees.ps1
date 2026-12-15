# Declarations only. No native library is compiled/loaded by dot-sourcing this file.
$script:hostTrees=New-Object 'System.Collections.Generic.List[object]'
$script:HostTreeFactory=$null
function Get-HostBudget([int]$PhaseMs=900000){
 $cutoff=if($cleanupMode){$cleanupDeadline}else{$deadline}
 $remaining=[math]::Floor(($cutoff-[DateTime]::UtcNow).TotalMilliseconds)
 if($PhaseMs -lt 1 -or $remaining -lt 1){throw 'Host phase deadline already exhausted'}
 return [int][math]::Min($PhaseMs,$remaining)
}
function Initialize-HostTreeFactory($native){
 if(-not $native.frozen -or -not $native.qualified -or -not $native.binaryPath -or -not $native.binarySha256){throw 'NATIVE_BUILD_FREEZE_AND_QUALIFICATION_PENDING'}
 $binPath=if([IO.Path]::IsPathRooted($native.binaryPath)){$native.binaryPath}else{Join-Path $repository $native.binaryPath}
 if(-not (Test-Path -LiteralPath $binPath)){throw 'Owned host library missing on disk'}
 $actual=(Get-FileHash -LiteralPath $binPath -Algorithm SHA256).Hash.ToLowerInvariant()
 if($actual -cne $native.binarySha256){throw 'Owned host library hash mismatch'}
 $null=[Reflection.Assembly]::LoadFile($binPath)
 $script:HostTreeFactory={param($image,$line,$cwd,$out,$err,$cutoffTicks) [StressForge.Inv03.HostV5.OwnedTree]::CreateSuspended($image,$line,$cwd,$out,$err,$cutoffTicks)}
}
function Start-OwnedProcess([string]$File,[string[]]$Arguments,[string]$WorkingDirectory,[string]$Prefix,[int]$PhaseMs=900000){
 $duration=Get-HostBudget $PhaseMs
 if(-not $script:HostTreeFactory){throw 'Owned host factory unavailable; unsafe fallback forbidden'}
 $line=(@((Quote-Argument $File))+@($Arguments | ForEach-Object {Quote-Argument $_})) -join ' '
 $cutoff=if($cleanupMode){$cleanupDeadline}else{$deadline}
 $phaseCutoff=[DateTime]::UtcNow.AddMilliseconds($PhaseMs);if($phaseCutoff -lt $cutoff){$cutoff=$phaseCutoff}
 $tree=& $script:HostTreeFactory $File $line $WorkingDirectory ($Prefix+'.out.log') ($Prefix+'.err.log') $cutoff.Ticks
 if(-not $tree){throw 'Owned factory returned no suspended tree'}
 $record=@{Tree=$tree;Id=$tree.Id;Cutoff=$cutoff;Prefix=$Prefix;Verified=$false;RootExited=$false;ActiveProcesses=$null;Outcome='pending';ExitCode=$null}
 $script:hostTrees.Add($record) # Registered before Resume; native membership was atomic at CreateProcess.
 $tree.Resume()
 return $tree
}
function Find-HostRecord($tree){
 $matches=@($script:hostTrees | Where-Object {[object]::ReferenceEquals($_.Tree,$tree)})
 if($matches.Count -ne 1){throw 'Unknown host tree identity'}
 return $matches[0]
}
function Wait-OwnedProcess($tree,[int]$SliceMs=500){
 $r=Find-HostRecord $tree
 if($r.Verified){return $true}
 $remaining=[math]::Floor(($r.Cutoff-[DateTime]::UtcNow).TotalMilliseconds)
 if($remaining -lt 1){return $false}
 return $tree.WaitForExit([int][math]::Max(1,[math]::Min($SliceMs,$remaining)))
}
function Confirm-HostEmpty($tree,[string]$outcome){
 $r=Find-HostRecord $tree
 if($r.Verified){return}
 if(-not $tree.RootExited -or $tree.ActiveProcesses -ne 0){throw 'Host descendants not verified empty'}
 $r.ExitCode=$tree.ExitCode;$tree.CloseVerified()
 $r.RootExited=$true;$r.ActiveProcesses=0;$r.Outcome=$outcome;$r.Verified=$true
}
function Stop-OwnedProcess($tree){
 $r=Find-HostRecord $tree
 if($r.Verified){return}
 Start-FailureCleanup
 $duration=Get-HostBudget 5000
 $tree.Kill() # Always attempt entire-job termination even if accounting was unavailable.
 if(-not $tree.WaitForExit($duration)){throw 'Owned host tree join deadline exhausted'}
 Confirm-HostEmpty $tree 'terminated-or-failure-cleanup'
}
function Join-OwnedProcess($tree){
 $r=Find-HostRecord $tree
 while(-not (Wait-OwnedProcess $tree)){
  if([DateTime]::UtcNow -ge $r.Cutoff){Stop-OwnedProcess $tree;throw 'Host phase execution deadline exceeded'}
 }
 if($tree.TimedOut -or [DateTime]::UtcNow -gt $r.Cutoff){Stop-OwnedProcess $tree;throw 'Host phase execution deadline exceeded'}
 Confirm-HostEmpty $tree 'completed'
 return $r.ExitCode
}
function Clear-OwnedHostTrees {
 $errors=@();foreach($r in $script:hostTrees){if(-not $r.Verified){try{Stop-OwnedProcess $r.Tree}catch{$errors+=$_.Exception.Message}}}
 return $errors
}
function Get-HostTreeProof {
 $records=@($script:hostTrees | ForEach-Object {@{id=$_.Id;prefix=[IO.Path]::GetFileName($_.Prefix);verified=$_.Verified;rootExited=$_.RootExited;activeProcesses=$_.ActiveProcesses;outcome=$_.Outcome;exitCode=$_.ExitCode}})
 return @{hostDescendantsVerifiedEmpty=(@($records | Where-Object {-not $_.verified -or -not $_.rootExited -or $_.activeProcesses -ne 0}).Count -eq 0);records=$records}
}
