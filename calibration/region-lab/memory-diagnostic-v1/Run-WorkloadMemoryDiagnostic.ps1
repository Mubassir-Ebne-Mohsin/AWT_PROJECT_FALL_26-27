param([switch]$Execute)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$memoryPackage=$PSScriptRoot
$memoryRepository=[IO.Path]::GetFullPath((Join-Path $memoryPackage '..\..\..'))
# Prepared launcher is copied to docs/audit/<run>; its exact source/helper paths are in the packet.
$memoryPacketPath=Join-Path $memoryPackage 'memory-diagnostic.proposed.json'
$memoryPlan=Get-Content -LiteralPath (Join-Path $memoryPackage 'activation-plan.proposed.json') -Raw | ConvertFrom-Json
$memoryPacket=Get-Content -LiteralPath $memoryPacketPath -Raw | ConvertFrom-Json
function Get-MemoryBootstrapHash {
 param([string]$File)
 $algorithm=[Security.Cryptography.SHA256]::Create();$inputStream=[IO.File]::OpenRead($File)
 try{return [BitConverter]::ToString($algorithm.ComputeHash($inputStream)).Replace('-','').ToLowerInvariant()}finally{$inputStream.Dispose();$algorithm.Dispose()}
}
if((Get-MemoryBootstrapHash $memoryPacketPath) -ne $memoryPlan.packetSha256 -or $memoryPacket.scope -ne 'ENGINEERING_MEMORY_ONLY'){throw 'MEMORY_BOOTSTRAP_PACKET'}
if((Get-MemoryBootstrapHash $memoryPacket.observerLibrary.path) -ne $memoryPacket.observerLibrary.sha256){throw 'MEMORY_BOOTSTRAP_LIBRARY'}
. $memoryPacket.observerLibrary.path
function Assert-MemoryBinding {
 param($Expected,$Observed)
 if($Expected.pid -ne $Observed.pid -or [string]$Expected.creationFileTime -cne [string]$Observed.creationFileTime){throw 'MEMORY_PROCESS_IDENTITY_MISMATCH'}
 return $true
}
function Write-MemoryNew {
 param([string]$File,$Value)
 Write-SfNewJson $File $Value
}
function Read-MemoryProcess {
 param($Record)
 $expected=$Record.expected;$process=$Record.process
 $row=[ordered]@{role=$Record.role;caseId=$Record.caseId;pid=$expected.pid;creationFileTime=[string]$expected.creationFileTime;identityMatched=$false;status='UNKNOWN';workingSetMiB=$null;privateMiB=$null;peakWorkingSetMiB=$null}
 try {
  if($Record.verified -and $process.HasExited){$row.identityMatched=$true;$row.status='EXITED_UNSAMPLED';return [pscustomobject]$row}
  $process.Refresh();$observed=[pscustomobject]@{pid=$process.Id;creationFileTime=[string]$process.StartTime.ToUniversalTime().ToFileTimeUtc()}
  $null=Assert-MemoryBinding $expected $observed;$Record.verified=$true
  $row.identityMatched=$true;$row.status='ALIVE';$row.workingSetMiB=$process.WorkingSet64/1MB;$row.privateMiB=$process.PrivateMemorySize64/1MB;$row.peakWorkingSetMiB=$process.PeakWorkingSet64/1MB
 } catch {$row.status='UNKNOWN'}
 return [pscustomobject]$row
}
function Open-MemoryRecord {
 param([string]$Role,[string]$CaseId,$Identity,$ExistingProcess=$null)
 $process=$ExistingProcess
 if($null -eq $process){$process=[Diagnostics.Process]::GetProcessById([int]$Identity.pid)}
 $null=$process.Handle
 $record=@{role=$Role;caseId=$CaseId;expected=$Identity;process=$process;verified=$false}
 $observed=Read-MemoryProcess $record
 if(-not $observed.identityMatched){$process.Dispose();throw 'MEMORY_PROCESS_IDENTITY_MISMATCH'}
 return $record
}
function Read-MemoryPhase {
 $last=$null
 for($i=0;$i -lt 32;$i++){
  $file=Join-Path $memoryPacket.outputRoot ('phase-{0:D3}.json' -f $i)
  if(-not (Test-Path -LiteralPath $file)){break}
  try{$row=Get-Content -LiteralPath $file -Raw | ConvertFrom-Json}catch{break}
  if($row.runId -ne $memoryPacket.runId -or $row.packetSha256 -ne $memoryPlan.packetSha256){throw 'MEMORY_PHASE_CONTEXT'}
  $last=$row
 }
 return $last
}
if((Get-SfFileSha256 $memoryPacketPath) -ne $memoryPlan.packetSha256){throw 'MEMORY_PACKET_HASH'}
if($memoryPacket.scope -ne 'ENGINEERING_MEMORY_ONLY' -or $memoryPacket.format -ne 'SF_MEMORY_DIAGNOSTIC_V1_PROPOSAL'){throw 'MEMORY_PACKET_SCOPE'}
foreach($pin in $memoryPacket.pins){if((Get-SfFileSha256 $pin.path) -ne $pin.sha256){throw 'MEMORY_SOURCE_CHANGED'}}
if(-not $Execute){[pscustomobject]@{verified=$true;scope='ENGINEERING_MEMORY_ONLY';packetSha256=$memoryPlan.packetSha256;receiptActivated=$false;nativeExecuted=$false;message='Review only. Explicit engineering-run receipt required before -Execute.'} | ConvertTo-Json -Compress;return}
$memoryReceipt=Get-Content -LiteralPath $memoryPacket.receiptPath -Raw | ConvertFrom-Json
if($memoryReceipt.status -ne 'ACTIVE' -or $memoryReceipt.mode -ne 'ENGINEERING_ONLY' -or $memoryReceipt.engineeringRulesApproved -ne $true -or $memoryReceipt.packetSha256 -ne $memoryPlan.packetSha256){throw 'ACTIVE_ENGINEERING_RECEIPT_REQUIRED'}
if((Test-Path -LiteralPath $memoryPacket.outputRoot) -or (Test-Path -LiteralPath (Join-Path $memoryPackage 'manual-invocation.json'))){throw 'MEMORY_ATTEMPT_ALREADY_SPENT'}
Write-MemoryNew (Join-Path $memoryPackage 'manual-invocation.json') ([pscustomobject]@{scope='ENGINEERING_MEMORY_ONLY';measureInvocations=1;automaticRetry=$false;packetSha256=$memoryPlan.packetSha256})
$memoryWatch=[Diagnostics.Stopwatch]::StartNew();$memoryRunner=$null;$memoryHeld=[Collections.Generic.List[object]]::new();$memoryFailure=$null;$memorySamples=[Collections.Generic.List[object]]::new();$memoryStdout=$null;$memoryStderr=$null;$memoryIndex=0;$memoryOwnedIndex=0
try {
 # Prime/read the host counters before launching the harness; unknown data never become zero.
 $memoryBefore=@()
 for($i=0;$i -lt 3;$i++){$raw=Read-SfHostSnapshot $false;$hostRow=Convert-SfHostSample $raw $i $memoryWatch.Elapsed.TotalMilliseconds 0 'REAL_HOST';$memoryBefore+=$hostRow;Write-MemoryNew (Join-Path $memoryPackage ('observer-baseline-{0}.json' -f $i)) ([pscustomobject]@{scope='ENGINEERING_MEMORY_ONLY';packetSha256=$memoryPlan.packetSha256;runId=$memoryPacket.runId;sample=$hostRow});if(-not $hostRow.memoryValid -or -not $hostRow.cpuValid -or -not $hostRow.observerMemoryValid -or $hostRow.availableMiB -lt $memoryPacket.memoryLimits.availableMiB){throw 'ENGINEERING_PRELAUNCH_RESOURCE_STOP'};Start-Sleep -Milliseconds 500}
 $info=[Diagnostics.ProcessStartInfo]::new();$info.FileName=$memoryPacket.node.path;$info.UseShellExecute=$false;$info.CreateNoWindow=$true;$info.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden;$info.RedirectStandardOutput=$true;$info.RedirectStandardError=$true
 $info.EnvironmentVariables.Clear();foreach($property in $memoryPacket.profiles[0].environment.PSObject.Properties){$info.EnvironmentVariables[$property.Name]=[string]$property.Value}
 $observer=[Diagnostics.Process]::GetCurrentProcess();$observerIdentity=[pscustomobject]@{pid=$observer.Id;creationFileTime=[string]$observer.StartTime.ToUniversalTime().ToFileTimeUtc()}
 $arguments=@('--max-old-space-size=96',$memoryPacket.runner.path,'--run-engineering-only',$memoryPacketPath,$memoryPlan.packetSha256,$memoryPacket.receiptPath,[string]$observerIdentity.pid,$observerIdentity.creationFileTime)
 foreach($argument in $arguments){if($argument.Contains('"') -or $argument.EndsWith('\')){throw 'MEMORY_ARGUMENT_QUOTING'}}
 $info.Arguments=($arguments | ForEach-Object {'"'+$_+'"'}) -join ' '
 $memoryRunner=[Diagnostics.Process]::Start($info);$null=$memoryRunner.Handle;$memoryStdout=$memoryRunner.StandardOutput.ReadToEndAsync();$memoryStderr=$memoryRunner.StandardError.ReadToEndAsync()
 $runnerIdentity=[pscustomobject]@{pid=$memoryRunner.Id;creationFileTime=[string]$memoryRunner.StartTime.ToUniversalTime().ToFileTimeUtc()}
 $memoryHeld.Add((Open-MemoryRecord 'runner' 'runner' $runnerIdentity $memoryRunner));$memoryHeld.Add((Open-MemoryRecord 'observer' 'observer' $observerIdentity $observer))
 while(-not $memoryRunner.HasExited){
  if($memoryWatch.Elapsed.TotalMilliseconds -gt 100000){throw 'MEMORY_EXTERNAL_DEADLINE'}
  if(Test-Path -LiteralPath $memoryPacket.outputRoot){
   while($memoryOwnedIndex -lt 4){
    $ownedFile=Join-Path $memoryPacket.outputRoot ('owned-{0:D3}.json' -f $memoryOwnedIndex)
    if(-not (Test-Path -LiteralPath $ownedFile)){break}
    try{$owned=Get-Content -LiteralPath $ownedFile -Raw | ConvertFrom-Json}catch{break}
    if($owned.scope -ne 'ENGINEERING_MEMORY_ONLY' -or $owned.runId -ne $memoryPacket.runId -or $owned.packetSha256 -ne $memoryPlan.packetSha256 -or $owned.role -notin @('shim','root')){throw 'MEMORY_OWNED_CONTEXT'}
    $memoryHeld.Add((Open-MemoryRecord $owned.role $owned.caseId $owned.identity));$memoryOwnedIndex++
   }
   $requestFile=Join-Path $memoryPacket.outputRoot ('request-{0:D3}.json' -f $memoryIndex)
   if(Test-Path -LiteralPath $requestFile){
    $request=$null;try{$request=Get-Content -LiteralPath $requestFile -Raw | ConvertFrom-Json}catch{}
    if($null -ne $request){
     if($request.id -ne $memoryIndex -or $request.runId -ne $memoryPacket.runId -or $request.packetSha256 -ne $memoryPlan.packetSha256 -or $request.observerPid -ne $observerIdentity.pid -or $request.observerCreated -ne $observerIdentity.creationFileTime){throw 'MEMORY_REQUEST_CONTEXT'}
     $before=Read-MemoryPhase;$start=$memoryWatch.Elapsed.TotalMilliseconds;$raw=Read-SfHostSnapshot $false;$end=$memoryWatch.Elapsed.TotalMilliseconds;$hostRow=Convert-SfHostSample $raw $memoryIndex $end ($end-$start) 'REAL_HOST';$after=Read-MemoryPhase
     $processRows=@($memoryHeld | ForEach-Object {Read-MemoryProcess $_})
     $sample=[pscustomobject]@{scope='ENGINEERING_MEMORY_ONLY';captureMode='REAL_HOST_ENGINEERING';runId=$memoryPacket.runId;packetSha256=$memoryPlan.packetSha256;producerPid=$observerIdentity.pid;producerCreationFileTime=$observerIdentity.creationFileTime;requestId=$request.id;requestNonce=$request.nonce;sequence=$memoryIndex;queryDurationMs=($end-$start);host=$hostRow;processes=$processRows;errors=@();phaseBefore=$before;phaseAfter=$after;observedObserverMs=$end}
     $file=Join-Path $memoryPacket.outputRoot ('response-{0:D3}.json' -f $memoryIndex);Write-MemoryNew $file $sample
     Write-MemoryNew ($file+'.done') ([pscustomobject]@{complete=$true;sequence=$memoryIndex})
     $memorySamples.Add($sample);$memoryIndex++
     if($memoryIndex -gt 100){throw 'MEMORY_OBSERVER_BUDGET'}
    }
   }
  }
  Start-Sleep -Milliseconds 50
 }
 $memoryRunner.WaitForExit()
} catch {$memoryFailure=$_.Exception.Message}
finally {
 # Emergency control is limited to held, identity-verified shim/runner handles, never a PID/parent-tree sweep.
 foreach($record in @($memoryHeld | Where-Object {$_.role -eq 'shim'})+@($memoryHeld | Where-Object {$_.role -eq 'runner'})){
  try{if($record.verified -and -not $record.process.HasExited){$current=[pscustomobject]@{pid=$record.process.Id;creationFileTime=[string]$record.process.StartTime.ToUniversalTime().ToFileTimeUtc()};$null=Assert-MemoryBinding $record.expected $current;$record.process.Kill();if(-not $record.process.WaitForExit(5000)){$memoryFailure='MEMORY_HELD_PROCESS_JOIN_FAILED'}}}catch{$memoryFailure='MEMORY_EMERGENCY_JOIN_UNCONFIRMED'}
 }
 $memoryWatch.Stop()
}
foreach($task in @($memoryStdout,$memoryStderr)){
 if($null -ne $task){try{if(-not $task.Wait(5000)){$memoryFailure='MEMORY_RUNNER_STREAM_JOIN_FAILED'}}catch{$memoryFailure='MEMORY_RUNNER_STREAM_JOIN_FAILED'}}
}
if(Test-Path -LiteralPath $memoryPacket.outputRoot){
 $stdout=if($null -ne $memoryStdout -and $memoryStdout.Status -eq [Threading.Tasks.TaskStatus]::RanToCompletion){$memoryStdout.Result}else{'UNJOINED_STDOUT'}
 $stderr=if($null -ne $memoryStderr -and $memoryStderr.Status -eq [Threading.Tasks.TaskStatus]::RanToCompletion){$memoryStderr.Result}else{'UNJOINED_STDERR'}
 if($stdout.Length -gt 65536 -or $stderr.Length -gt 16384){$memoryFailure='MEMORY_CONSOLE_OUTPUT_BUDGET'}
 $final=[pscustomobject]@{scope='ENGINEERING_MEMORY_ONLY';observerFailure=$memoryFailure;observations=$memorySamples.Count;beforeRunner=$memoryBefore;runnerExitCode=$(if($null -ne $memoryRunner -and $memoryRunner.HasExited){$memoryRunner.ExitCode}else{$null});runnerStreamsJoined=($null -ne $memoryStdout -and $null -ne $memoryStderr -and $memoryStdout.Status -eq [Threading.Tasks.TaskStatus]::RanToCompletion -and $memoryStderr.Status -eq [Threading.Tasks.TaskStatus]::RanToCompletion);runtimeQualified=$false;acceptance=$false;productionCalibrated=$false;runnerConsole=$stdout;runnerStderr=$stderr}
 Write-MemoryNew (Join-Path $memoryPacket.outputRoot 'observer-summary.json') $final
 $all=@(Get-ChildItem -LiteralPath $memoryPacket.outputRoot -File | ForEach-Object {[pscustomobject]@{name=$_.Name;sha256=Get-SfFileSha256 $_.FullName}})
 Write-MemoryNew (Join-Path $memoryPacket.outputRoot 'observer-artifacts.json') ([pscustomobject]@{scope='ENGINEERING_MEMORY_ONLY';files=$all})
 $final | ConvertTo-Json -Depth 6
}else{$noRunner=[pscustomobject]@{scope='ENGINEERING_MEMORY_ONLY';observerFailure=$memoryFailure;attemptMarkerCreated=$true;runtimeQualified=$false;acceptance=$false};Write-MemoryNew (Join-Path $memoryPackage 'observer-no-runner-result.json') $noRunner;$noRunner | ConvertTo-Json -Compress}
$memoryRunnerExitCode=if($null -ne $memoryRunner -and $memoryRunner.HasExited){$memoryRunner.ExitCode}else{$null}
foreach($record in $memoryHeld){$record.process.Dispose()}
if($null -ne $memoryFailure -or ($null -ne $memoryRunnerExitCode -and $memoryRunnerExitCode -ne 0)){throw 'Engineering diagnostic incomplete. Preserve output; do not retry.'}
