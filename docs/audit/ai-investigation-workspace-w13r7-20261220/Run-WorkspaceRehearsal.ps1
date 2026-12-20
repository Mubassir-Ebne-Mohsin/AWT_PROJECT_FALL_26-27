param([ValidateSet('Rehearsal')][string]$Phase='Rehearsal',[switch]$Execute)
$ErrorActionPreference='Stop'
if((Test-Path Env:NODE_OPTIONS) -or (Test-Path Env:NODE_PATH)){throw 'UNREVIEWED_NODE_PRELOAD_ENVIRONMENT_NO_ATTEMPT'}
$repository=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$taskTools=Join-Path $repository 'nest-boilerplate/nest-boilerplate/test/investigation-workspace-w13r7'
$node=(Get-Command node -ErrorAction Stop).Source
$check=Join-Path $taskTools 'check.cjs'
$phaseName=$Phase.ToLowerInvariant()
& $node --max-old-space-size=192 $check --verify
if($LASTEXITCODE -ne 0){throw 'PACKET_VERIFICATION_FAILED_NO_ATTEMPT'}
if(-not $Execute){Write-Output 'Review only. No resource preflight, native loading, Docker, build, browser or attempt consumption.';return}
if(([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'ELEVATED_ADMIN_SHELL_FORBIDDEN_ATTEMPT_UNUSED: open a normal (non-Administrator) PowerShell window for PostgreSQL initdb'}
& $node --max-old-space-size=192 $check --approval $phaseName
if($LASTEXITCODE -ne 0){throw 'PHASE_RECEIPT_OR_BUILD_BINDING_FAILED_NO_ATTEMPT; see the specific error above'}
$p=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'control.json') -Raw | ConvertFrom-Json
& $node --max-old-space-size=192 $check --preflight $phaseName
if($LASTEXITCODE -ne 0){throw ('PHASE_PREREQUISITE_FAILED_ATTEMPT_UNUSED:'+ $phaseName+'; see the specific RAM/CPU/Docker error above')}
$power=Join-Path $repository $p.power.path
1..3 | ForEach-Object {
 $taskOs=Get-CimInstance Win32_OperatingSystem
 $taskCpu=Get-CimInstance Win32_ComputerSystem
 $taskAc=(& $power | Out-String).Trim()
 if($LASTEXITCODE -ne 0 -or $taskAc -cne 'Online'){throw ('AC_POWER_REQUIRED_NO_ATTEMPT: observed '+$taskAc)}
 Write-Host ('Advisory {0}/3: {1} MiB available; CPUs {2}; AC Online.' -f $_,[math]::Floor($taskOs.FreePhysicalMemory/1024),$taskCpu.NumberOfLogicalProcessors)
 $minRam=768;if($taskOs.FreePhysicalMemory/1024 -lt $minRam){throw ('LOW_AVAILABLE_RAM_NO_ATTEMPT: '+[math]::Floor($taskOs.FreePhysicalMemory/1024)+' MiB; required '+$minRam+' MiB; phase '+$Phase)}
 if($taskCpu.NumberOfLogicalProcessors -lt 4){throw 'INSUFFICIENT_CPUS_NO_ATTEMPT: required 4'}
 if($_ -lt 3){Start-Sleep -Seconds 2}
}
foreach($taskPort in @($p.ports.web,$p.ports.api,$p.ports.postgres,$p.ports.redis)){
 $taskListener=New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback,[int]$taskPort)
 try{$taskListener.Start()}finally{$taskListener.Stop()}
}
. (Join-Path $repository 'docs/audit/s9-m6-inv03-v9-20261215/HostTrees.ps1')
Initialize-HostTreeFactory $p.nativeHostTree
& $node --max-old-space-size=192 $check --consume $phaseName
if($LASTEXITCODE -ne 0){throw 'ATTEMPT_CONSUMPTION_FAILED_STOP'}
$run=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot ('runs/'+$p.runId)))
$phasePolicy=$p.phases.$phaseName
$deadline=[DateTime]::UtcNow.AddMilliseconds($phasePolicy.workMs)
$cleanupMode=$false
$cleanupDeadline=$deadline
$pgBin='C:\Program Files\PostgreSQL\17\bin'
$pgClusterName='stressforge-'+$p.runId
$pgClusterRoot=[IO.Path]::GetFullPath((Join-Path ([IO.Path]::GetTempPath()) $pgClusterName))
$pgData=Join-Path $pgClusterRoot 'data'
$pgStarted=$false
function Quote-Argument([string]$s){if($s.Length -eq 0){return '""'};if($s -notmatch '[\s"]'){return $s};return '"'+([regex]::Replace([regex]::Replace($s,'(\\*)"','$1$1\"'),'(\\+)$','$1$1'))+'"'}
function Start-FailureCleanup {if(-not $script:cleanupMode){$script:cleanupMode=$true;$script:cleanupDeadline=[DateTime]::UtcNow.AddMilliseconds($phasePolicy.cleanupMs)}}
function Invoke-PgUtility([string]$Exe,[string[]]$PgArgs,[string]$Label,[int]$TimeoutSec){
 $out=Join-Path $run ($Label+'.stdout.log')
 $err=Join-Path $run ($Label+'.stderr.log')
 $argLine=($PgArgs | ForEach-Object { Quote-Argument $_ }) -join ' '
 $proc=Start-Process -FilePath $Exe -ArgumentList $argLine -RedirectStandardOutput $out -RedirectStandardError $err -NoNewWindow -PassThru
 $null=$proc.Handle
 if(-not $proc.WaitForExit($TimeoutSec*1000)){
  try{$proc.Kill()}catch{}
  [IO.File]::WriteAllText((Join-Path $run ($Label+'.process.json')),(@{pid=$proc.Id;code=$null;error='PG_UTILITY_DEADLINE';executable=$Exe}|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
  throw ('PG_UTILITY_DEADLINE:'+$Label)
 }
 $proc.WaitForExit()
 $code=$proc.ExitCode
 [IO.File]::WriteAllText((Join-Path $run ($Label+'.process.json')),(@{pid=$proc.Id;code=$code;error=$null;executable=$Exe}|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
 if($null -eq $code -or $code -ne 0){throw ('PG_UTILITY_FAILED:'+$Label+':exit='+$code)}
}
function Invoke-WorkspacePhase([string]$Label,[string]$Script,[string[]]$TaskArguments,[int]$LimitMs){
 $phase=Start-OwnedProcess $node (@('--max-old-space-size=192',(Join-Path $taskTools $Script))+$TaskArguments) $run (Join-Path $run $Label) -PhaseMs $LimitMs
 $nextAc=[DateTime]::UtcNow
 while(-not (Wait-OwnedProcess $phase)){
  $record=Find-HostRecord $phase
  if([DateTime]::UtcNow -ge $record.Cutoff){Stop-OwnedProcess $phase;throw 'HOST_PHASE_DEADLINE'}
  if(-not $cleanupMode -and (Test-Path -LiteralPath (Join-Path $run ($phaseName+'-memory/resource-stop.json')))){Stop-OwnedProcess $phase;throw 'RESOURCE_OR_OBSERVER_GATE'}
  if(-not $cleanupMode -and [DateTime]::UtcNow -ge $nextAc){$ac=(& $power | Out-String).Trim();if($LASTEXITCODE -ne 0 -or $ac -cne 'Online'){Stop-OwnedProcess $phase;throw 'AC_POWER_GATE'};$nextAc=[DateTime]::UtcNow.AddSeconds(5)}
 }
 $exit=Join-OwnedProcess $phase
 if($exit -ne 0){throw ('PHASE_FAILED_NO_RETRY:'+ $Label)}
}
function Remove-VerifiedTemporaryDirectory([string]$Relative){
 if($Relative -cnotin @('browser-temp')){throw 'TEMP_TARGET_NOT_DECLARED'}
 $target=[IO.Path]::GetFullPath((Join-Path $run $Relative))
 if(-not $target.StartsWith($run+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'TEMP_PATH_ESCAPE'}
 $marker=Get-Content -LiteralPath (Join-Path $run 'ownership.json') -Raw | ConvertFrom-Json
 if($marker.scope -cne 'AI_INVESTIGATION_WORKSPACE_W13R7' -or $marker.runId -cne $p.runId){throw 'TEMP_OWNERSHIP_MISMATCH'}
 if(-not (Test-Path -LiteralPath $target)){return}
 function Assert-NoReparse([string]$Path){$item=Get-Item -LiteralPath $Path -Force;if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'TEMP_REPARSE_REFUSED'};if($item.PSIsContainer){foreach($child in Get-ChildItem -LiteralPath $Path -Force){Assert-NoReparse $child.FullName}}}
 Assert-NoReparse $target
 Remove-Item -LiteralPath $target -Recurse -Force
 if(Test-Path -LiteralPath $target){throw 'TEMP_REMOVAL_UNVERIFIED'}
}
function Remove-VerifiedTempCluster([string]$ClusterName){
 if($ClusterName -cne ('stressforge-'+$p.runId)){throw 'TEMP_CLUSTER_NOT_DECLARED'}
 $tempBase=[IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
 $target=[IO.Path]::GetFullPath((Join-Path $tempBase $ClusterName))
 if(-not $target.StartsWith($tempBase+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'TEMP_CLUSTER_ESCAPE'}
 if(-not (Test-Path -LiteralPath $target)){return}
 $marker=Get-Content -LiteralPath (Join-Path $target 'ownership.json') -Raw | ConvertFrom-Json
 if($marker.scope -cne 'AI_INVESTIGATION_WORKSPACE_W13R7' -or $marker.runId -cne $p.runId){throw 'TEMP_CLUSTER_OWNERSHIP_MISMATCH'}
 function Assert-NoReparse([string]$Path){$item=Get-Item -LiteralPath $Path -Force;if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'TEMP_REPARSE_REFUSED'};if($item.PSIsContainer){foreach($child in Get-ChildItem -LiteralPath $Path -Force){Assert-NoReparse $child.FullName}}}
 Assert-NoReparse $target
 Remove-Item -LiteralPath $target -Recurse -Force
 if(Test-Path -LiteralPath $target){throw 'TEMP_CLUSTER_REMOVAL_UNVERIFIED'}
}
$failure=$null;$temporaryDataRemoved=$false
try{
 Write-Host 'One separately authorized REHEARSAL using the verified W13 build. No rebuild; keep AC connected.'
 if(Test-Path -LiteralPath $pgClusterRoot){throw 'PG_CLUSTER_EXISTS_NO_RETRY'}
 New-Item -ItemType Directory -Path $pgClusterRoot -ErrorAction Stop | Out-Null
 [IO.File]::WriteAllText((Join-Path $pgClusterRoot 'ownership.json'),(@{runId=$p.runId;scope='AI_INVESTIGATION_WORKSPACE_W13R7'}|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
 Invoke-PgUtility (Join-Path $pgBin 'initdb.exe') @('-D',$pgData,'-U','sf_iw13r7_fixture','-A','trust','--encoding=UTF8','--no-locale') 'pg-init' 45
 [IO.File]::WriteAllText((Join-Path $run 'postgres-intent.json'),(@{runId=$p.runId;clusterRoot=$pgClusterRoot;data=$pgData}|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
 $pgStarted=$true
 $pgOpts='-h 127.0.0.1 -p '+$p.ports.postgres+' -c shared_buffers=16MB -c max_connections=8 -c work_mem=1MB -c maintenance_work_mem=16MB'
 Invoke-PgUtility (Join-Path $pgBin 'pg_ctl.exe') @('-D',$pgData,'-l',(Join-Path $run 'postgres.log'),'-w','-t','15','-o',$pgOpts,'start') 'pg-start' 25
 Invoke-WorkspacePhase 'runtime' 'driver.cjs' @('runtime',$run) 360000
}catch{$failure=$_.Exception.Message}
finally{
 Start-FailureCleanup
 $errors=@(Clear-OwnedHostTrees)
 if($errors.Count -gt 0){$failure='OWNED_HOST_CLEANUP_UNVERIFIED'}
 if($pgStarted){
  try{
   Invoke-PgUtility (Join-Path $pgBin 'pg_ctl.exe') @('-D',$pgData,'-w','-t','10','stop','-m','fast') 'pg-stop' 20
  }catch{if(-not $failure){$failure='OWNED_PG_STOP_UNVERIFIED'}}
  $postmasterAbsent=-not (Test-Path -LiteralPath (Join-Path $pgData 'postmaster.pid'))
  [IO.File]::WriteAllText((Join-Path $run 'pg-stop-host.json'),(@{pgStopped=$postmasterAbsent;postmasterPidAbsent=$postmasterAbsent}|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
  if(-not $postmasterAbsent){$failure='OWNED_PG_STOP_UNVERIFIED'}
 }
 $proof=Get-HostTreeProof
 if($proof.hostDescendantsVerifiedEmpty){
  try{Invoke-WorkspacePhase 'external-cleanup' 'cleanup.cjs' @($run) 60000}catch{$failure='OWNED_EXTERNAL_CLEANUP_UNVERIFIED'}
  try{Remove-VerifiedTemporaryDirectory 'browser-temp';Remove-VerifiedTempCluster $pgClusterName;$temporaryDataRemoved=$true}catch{$failure='OWNED_TEMP_CLEANUP_UNVERIFIED'}
 }
 $proof=Get-HostTreeProof
 $taskResult=@{phase=$phaseName;failure=$failure;proof=$proof;temporaryDataRemoved=$temporaryDataRemoved;liveModelCalls=0;featureComplete=$false}|ConvertTo-Json -Depth 12
 [IO.File]::WriteAllText((Join-Path $run ($phaseName+'-host-result.json')),$taskResult,[Text.UTF8Encoding]::new($false))
}
& $node --max-old-space-size=192 $check --seal $phaseName
if($LASTEXITCODE -ne 0){throw 'EVIDENCE_SEAL_FAILED_PRESERVE_NO_RETRY'}
Write-Host ('Evidence: '+$run)
if($failure){throw ($failure+'; preserve evidence, do not retry.')}
& $node --max-old-space-size=192 $check --verify-phase $phaseName
if($LASTEXITCODE -ne 0){throw 'SAVED_RUN_VERIFICATION_FAILED_NO_RETRY'}
Write-Host 'Full workspace rehearsal verified using the sealed W13 build. Live inference remains off; feature completion is not implied.'
