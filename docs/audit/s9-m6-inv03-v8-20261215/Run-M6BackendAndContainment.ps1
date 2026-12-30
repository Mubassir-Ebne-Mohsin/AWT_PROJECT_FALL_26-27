param([switch]$Execute)
$ErrorActionPreference='Stop'
$repository='C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
Set-Location -LiteralPath $repository
. (Join-Path $PSScriptRoot 'HostTrees.ps1')
$protocolPath=Join-Path $PSScriptRoot 'm6-containment-protocol.proposed.json'
$verifier=Join-Path $PSScriptRoot 'verify-m6-protocol.mjs'
& node $verifier --verify-only $protocolPath
if($LASTEXITCODE -ne 0){throw 'Protocol verification failed'}
if(-not $Execute){Write-Output 'Review only. No Docker, services, host queries, receipt activation or attempt.';return}
& node $verifier --check-approval $protocolPath (Join-Path $PSScriptRoot 'approval.active.json')
if($LASTEXITCODE -ne 0){throw 'No exact active owner receipt; no host/native work permitted'}
$protocol=Get-Content -LiteralPath $protocolPath -Raw | ConvertFrom-Json
$runDir=Join-Path $PSScriptRoot $protocol.runId
if(Test-Path -LiteralPath $runDir){throw 'Run already exists; no retry'}
$power=Join-Path $repository $protocol.power.path
$os=Get-CimInstance Win32_OperatingSystem
$cpu=Get-CimInstance Win32_ComputerSystem
$ac=(& $power | Out-String).Trim()
if($LASTEXITCODE -ne 0 -or $ac -cne 'Online' -or $os.FreePhysicalMemory/1024 -lt 2048 -or $cpu.NumberOfLogicalProcessors -lt 4){throw 'Host eligibility failed before attempt consumption'}
foreach($port in @(5562,6396)){if(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue){throw "Isolated port $port occupied"}}
if([IO.Directory]::GetFiles('\\.\pipe\') -notcontains '\\.\pipe\dockerDesktopLinuxEngine'){throw 'Docker Desktop Linux engine pipe missing; start Docker Desktop before execution (attempt not consumed)'}
$docker=(Get-Command docker -ErrorAction Stop).Source
$node=(Get-Command node -ErrorAction Stop).Source
$apiDir=Join-Path $repository 'nest-boilerplate\nest-boilerplate'
$names=@('stressforge-s9-m6-run1-pg','stressforge-s9-m6-run1-redis','stressforge-s9-m6-run1-containment','stressforge-s9-m6-run1-parent-exit')
Initialize-HostTreeFactory $protocol.nativeHostTree
# Preflight inventory is performed after attempt consumption by the same owned host boundary.
& node $verifier --consume $protocolPath (Join-Path $PSScriptRoot 'approval.active.json')
if($LASTEXITCODE -ne 0){throw 'Exact owner receipt missing/invalid or invocation already consumed'}
New-Item -ItemType Directory -Path $runDir -ErrorAction Stop | Out-Null
$nonce=[Guid]::NewGuid().ToString('N')
$owned=@{}
$intended=@{}
$commandIndex=0
$deadline=[DateTime]::UtcNow.AddSeconds(900)
$cleanupMode=$false
$cleanupDeadline=$deadline
function Quote-Argument([string]$s){if($s.Length -eq 0){return '""'};if($s -notmatch '[\s"]'){return $s};return '"'+([regex]::Replace([regex]::Replace($s,'(\\*)"','$1$1\"'),'(\\+)$','$1$1'))+'"'}
function Start-FailureCleanup {
 if(-not $script:cleanupMode){$script:cleanupMode=$true;$script:cleanupDeadline=[DateTime]::UtcNow.AddSeconds(120)}
}
function Assert-WorkloadBudget {
 if($script:cleanupMode -or [DateTime]::UtcNow -ge $deadline){throw 'INV-03 workload budget exhausted or cleanup already entered'}
}
function Invoke-DockerCode([string[]]$DockerArgs,[int[]]$AllowedCodes=@(0),[int]$TimeoutSeconds=120){
 $cutoff=if($cleanupMode){$cleanupDeadline}else{$deadline}
 if([DateTime]::UtcNow -ge $cutoff){throw 'Owned Docker deadline already exhausted'}
 $end=[DateTime]::UtcNow.AddSeconds($TimeoutSeconds);if($end -gt $cutoff){$end=$cutoff}
 $script:commandIndex++;$prefix=Join-Path $runDir ('docker-'+$script:commandIndex)
 $remaining=[math]::Floor(($end-[DateTime]::UtcNow).TotalMilliseconds)
 $p=Start-OwnedProcess $docker $DockerArgs $repository $prefix -PhaseMs ([int]$remaining)
 $code=Join-OwnedProcess $p
 if($AllowedCodes -notcontains $code){throw "Owned Docker command failed ($code); inspect $prefix.err.log"}
 return @{Code=$code;Output=(Get-Content -LiteralPath ($prefix+'.out.log') -Raw)}
}
function Invoke-Docker([string[]]$DockerArgs,[int[]]$AllowedCodes=@(0),[int]$TimeoutSeconds=120){
 return (Invoke-DockerCode -DockerArgs $DockerArgs -AllowedCodes $AllowedCodes -TimeoutSeconds $TimeoutSeconds).Output
}
function Wait-OwnedPostgresReady([string]$ContainerId,[int]$MaxAttempts=30,[int]$PollSleepMs=1000){
 for($i=0;$i -lt $MaxAttempts;$i++){
  Assert-WorkloadBudget
  $res=Invoke-DockerCode -DockerArgs @('exec',$ContainerId,'pg_isready','-U','sf_s9_m6','-d','postgres') -AllowedCodes @(0,1,2) -TimeoutSeconds 5
  Assert-WorkloadBudget
  if($res.Code -eq 0){return}
  $rem=[math]::Floor(($deadline-[DateTime]::UtcNow).TotalMilliseconds)
  if($rem -lt 1){throw 'INV-03 workload budget exhausted during PG readiness'}
  if($i -lt ($MaxAttempts - 1)){Start-Sleep -Milliseconds ([int][math]::Min($PollSleepMs,$rem))}
 }
 throw 'Isolated PG readiness failed'
}
function Inspect-Owned([string]$id,[string]$name=''){
 if($id -notmatch '^[a-f0-9]{64}$'){throw 'Invalid immutable container ID'}
 $x=@((Invoke-Docker -DockerArgs @('inspect',$id)) | ConvertFrom-Json)[0]
 if($x.Id -cne $id -or $x.Config.Labels.'sf.audit' -cne $nonce -or ($name -and $x.Name -cne ('/'+$name))){throw 'Container ownership mismatch; no destructive action'}
 return $x
}
function Find-IntendedIds([string]$name){
 if(-not $intended.ContainsKey($name) -or $names -cnotcontains $name){throw 'Unknown create intent'}
 $raw=[string](Invoke-Docker -DockerArgs @('container','ls','--all','--no-trunc','--filter',('name=^/'+$name+'$'),'--format','{{.ID}}'))
 $ids=@($raw -split '\r?\n' | Where-Object {$_ -ne ''})
 if($ids.Count -gt 1 -or @($ids | Where-Object {$_ -notmatch '^[a-f0-9]{64}$'}).Count){throw 'Ambiguous Docker inventory'}
 return $ids
}
function Create-Owned([string]$name,[string[]]$Arguments){
 if($names -cnotcontains $name -or $script:intended.ContainsKey($name)){throw 'Unregistered or reused create intent'}
 $script:intended[$name]=@{id=$null;createUncertain=$true;removed=$false}
 Save-Json ('create-intent-'+$name+'.json') @{name=$name;nonce=$nonce;status='INTENDED_BEFORE_CREATE'}
 $id=([string](Invoke-Docker -DockerArgs (@('create','--name',$name,'--label',"sf.audit=$nonce")+$Arguments))).Trim()
 if($id -notmatch '^[a-f0-9]{64}$'){throw 'Invalid newly created container ID'}
 $script:owned[$name]=$id;$script:intended[$name].id=$id
 $null=Inspect-Owned $id $name
 $script:intended[$name].createUncertain=$false
 return $id
}
function Remove-Owned([string]$name){
 if(-not $script:intended.ContainsKey($name)){return}
 $intent=$script:intended[$name];$ids=@(Find-IntendedIds $name)
 if($intent.removed){if($ids.Count){throw 'Container name reappeared after removal'};return}
 if($ids.Count -eq 0){
  if($intent.createUncertain){throw 'Ambiguous create unresolved: absence cannot prove daemon completion'}
  $intent.removed=$true;$script:owned.Remove($name);return
 }
 $id=$ids[0]
 if($intent.id -and $intent.id -cne $id){throw 'Container immutable identity changed; refusing cleanup'}
 $null=Inspect-Owned $id $name
 $intent.id=$id;$script:owned[$name]=$id
 $null=Invoke-Docker -DockerArgs @('rm','-f',$id)
 if(@(Find-IntendedIds $name).Count){throw 'Owned container removal not verified'}
 $intent.createUncertain=$false;$intent.removed=$true;$script:owned.Remove($name)
}
function Save-Json([string]$name,$value){
 $file=Join-Path $runDir $name;$json=($value | ConvertTo-Json -Depth 30)+[Environment]::NewLine
 $encoding=New-Object System.Text.UTF8Encoding($false);$bytes=$encoding.GetBytes($json)
 $stream=[System.IO.File]::Open($file,[System.IO.FileMode]::CreateNew,[System.IO.FileAccess]::Write,[System.IO.FileShare]::None)
 try{$stream.Write($bytes,0,$bytes.Length)}finally{$stream.Dispose()}
}
function Wait-OutageObserved([string]$Path,[int]$WindowSeconds=20){
 $end=[DateTime]::UtcNow.AddSeconds($WindowSeconds)
 if($end -gt $deadline){$end=$deadline}
 while(-not (Test-Path -LiteralPath $Path)){
  Assert-WorkloadBudget
  if([DateTime]::UtcNow -ge $end){throw 'DB outage observation missing'}
  $rem=[math]::Floor(($end-[DateTime]::UtcNow).TotalMilliseconds)
  if($rem -lt 1){throw 'DB outage observation missing'}
  Start-Sleep -Milliseconds ([int][math]::Min(100,$rem))
 }
}
function Run-Jest([string]$phase){
 Assert-WorkloadBudget
 $env:SF_M6_PHASE=$phase;$env:SF_M6_PG_DB='sf_s9_m6_run1_'+$phase
 $p=Start-OwnedProcess $node @('--max-old-space-size=768','node_modules/jest/bin/jest.js','--config','test/jest-region-lab-m6.json','--runInBand','--json',('--outputFile='+ (Join-Path $runDir ($phase+'-jest.json')))) $apiDir (Join-Path $runDir $phase)
 try{while(-not (Wait-OwnedProcess $p 250)){
  Assert-WorkloadBudget
  $request=Join-Path $runDir 'request-db-restart.json'
  if($phase -eq 'phaseb' -and (Test-Path -LiteralPath $request) -and -not (Test-Path -LiteralPath (Join-Path $runDir 'db-stopped.json'))){
   $req=Get-Content -LiteralPath $request -Raw | ConvertFrom-Json
   if($req.action -cne 'RESTART_OWNED_POSTGRES' -or $req.runId -cne $protocol.runId){throw 'Invalid restart handshake'}
   $id=$owned[$names[0]];$null=Inspect-Owned $id;$null=Invoke-Docker -DockerArgs @('stop','--time','1',$id)
   Save-Json 'db-stopped.json' @{stopped=$true;id=$id}
   Wait-OutageObserved (Join-Path $runDir 'db-outage-observed.json') 20
   $null=Invoke-Docker -DockerArgs @('start',$id)
   Wait-OwnedPostgresReady $id
   Save-Json 'db-restarted.json' @{ready=$true;id=$id}
  }
 }}finally{$exited=$false;try{$exited=$p.HasExited}catch{$exited=$false};if(-not $exited){Stop-OwnedProcess $p}}
 $code=Join-OwnedProcess $p
 if($code -ne 0){throw "E2E $phase failed; no retry"}
}
$success=$false
try{
 $inventory=[string](Invoke-Docker -DockerArgs @('container','ls','--all','--format','{{.Names}}'))
 foreach($name in $names){if(($inventory -split '\r?\n') -ccontains $name){throw "Pre-existing container $name; refusing reuse or cleanup"}}
 Save-Json 'host-preflight.json' @{availableMiB=[math]::Floor($os.FreePhysicalMemory/1024);logicalCpus=$cpu.NumberOfLogicalProcessors;ac=$ac;ownerContainersUntouched=$true}
 $kind=(Invoke-Docker -DockerArgs @('info','--format','{{.OSType}}')).Trim();if($kind -ne 'linux'){throw 'Linux Docker engine required'}
 $pg=Create-Owned $names[0] @('--memory','512m','--publish','127.0.0.1:5562:5432','-e','POSTGRES_USER=sf_s9_m6','-e','POSTGRES_PASSWORD=sf_s9_m6_isolated_pass','-e','POSTGRES_DB=postgres',$protocol.images.postgres)
 $redis=Create-Owned $names[1] @('--memory','256m','--publish','127.0.0.1:6396:6379',$protocol.images.redis,'redis-server','--save','','--appendonly','no','--maxmemory','96mb')
 $null=Invoke-Docker -DockerArgs @('start',$pg,$redis)
 Wait-OwnedPostgresReady $pg
 $env:SF_M6_PG_HOST='127.0.0.1';$env:SF_M6_PG_PORT='5562';$env:SF_M6_PG_USER='sf_s9_m6';$env:SF_M6_PG_PASSWORD='sf_s9_m6_isolated_pass';$env:SF_M6_AUDIT_DIR=$runDir
 Run-Jest 'phasea'
 Run-Jest 'phaseb'
 Remove-Owned $names[0];Remove-Owned $names[1]
 Assert-WorkloadBudget
 $compiled=Join-Path $runDir 'compiled-dist'
 $compiler=Start-OwnedProcess $node @('--max-old-space-size=768',(Join-Path $PSScriptRoot 'compile-isolated-dist.mjs'),$compiled) $repository (Join-Path $runDir 'compile') -PhaseMs 240000
 if((Join-OwnedProcess $compiler) -ne 0){throw 'Isolated compilation failed'}
 Assert-WorkloadBudget
 $out=Join-Path $runDir 'phase-c-out';New-Item -ItemType Directory -Path $out -ErrorAction Stop | Out-Null
 $common=@('--init','--user','1000:1000','--read-only','--memory','256m','--memory-swap','256m','--pids-limit','32','--cpus','1','--cap-drop','ALL','--security-opt','no-new-privileges:true','--network','none','--cgroupns','private','--tmpfs','/tmp:size=16m,noexec,nosuid,nodev','--mount',"type=bind,source=$compiled\worker,target=/app/dist,readonly",'--mount',"type=bind,source=$out,target=/out",'-e','REGION_LAB_REQUIRE_OS_CONTAINMENT=true','-e','REGION_LAB_WORKER_ISOLATED=true')
 $cid=Create-Owned $names[2] ($common+@('--mount',"type=bind,source=$apiDir\test\verify-m6-os-containment.mjs,target=/app/verify.mjs,readonly",'--mount',"type=bind,source=$apiDir\test\fixtures\region-worker-m6-fault.cjs,target=/app/fault.cjs,readonly",'-e','SF_M6_DIST_ROOT=/app/dist','-e','SF_M6_FAULT_FIXTURE=/app/fault.cjs','-e','SF_M6_EXAMPLES_PATH=/unused','-e','SF_M6_CONTAINMENT_OUT=/out/os-containment.json',$protocol.images.node,'node','--max-old-space-size=64','/app/verify.mjs'))
 $null=Invoke-Docker -DockerArgs @('start','-a',$cid)
 $state=Inspect-Owned $cid
 if($state.State.Running -or $state.State.Pid -ne 0 -or $state.State.ExitCode -ne 0){throw 'Containment container not cleanly stopped'}
 Save-Json 'containment-container-state.json' @{id=$cid;running=$state.State.Running;pid=$state.State.Pid;exitCode=$state.State.ExitCode;memory=$state.HostConfig.Memory;pids=$state.HostConfig.PidsLimit}
 Remove-Owned $names[2]
 Assert-WorkloadBudget
 $parent=Create-Owned $names[3] ($common+@('--mount',"type=bind,source=$apiDir\test\fixtures\region-worker-parent-exit.cjs,target=/app/parent.cjs,readonly",$protocol.images.node,'node','--max-old-space-size=64','/app/parent.cjs'))
 $null=Invoke-Docker -DockerArgs @('start','-a',$parent) -AllowedCodes @(23)
 $state=Inspect-Owned $parent
 if($state.State.Running -or $state.State.Pid -ne 0 -or $state.State.ExitCode -ne 23){throw 'Parent-exit namespace teardown failed'}
 $proof=Get-Content -LiteralPath (Join-Path $out 'parent-exit-start.json') -Raw | ConvertFrom-Json
 if($proof.members -notcontains $proof.leafPid -or $proof.members -notcontains $proof.descendantPid){throw 'Parent-exit descendants were not exercised'}
 Save-Json 'parent-exit-proof.json' @{id=$parent;running=$false;pid=0;exitCode=23;start=$proof}
 Remove-Owned $names[3]
 foreach($f in @('m4-workflow-e2e.json','security-e2e.json','durability-e2e.json')){if(-not (Get-Content -LiteralPath (Join-Path $runDir $f) -Raw | ConvertFrom-Json).passed){throw "Incomplete evidence: $f"}}
 if(-not (Get-Content -LiteralPath (Join-Path $out 'os-containment.json') -Raw | ConvertFrom-Json).passed){throw 'Phase C failed'}
 $success=$true
}finally{
 Start-FailureCleanup
 $cleanupErrors=@(Clear-OwnedHostTrees)
 foreach($name in $names){try{Remove-Owned $name}catch{$cleanupErrors+=$_.Exception.Message}}
 # Second pass reaps any cleanup-phase host tree whose Resume() failed during Remove-Owned (V4-F2).
 $cleanupErrors+=@(Clear-OwnedHostTrees)
 $free=@{};foreach($port in @(5562,6396)){$free["port${port}Free"]= -not [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)}
 $unresolved=@($intended.Keys | Where-Object {-not $intended[$_].removed})
 $hostProof=Get-HostTreeProof
 Save-Json 'host-tree-proof.json' $hostProof
 Save-Json 'teardown.json' @{cleanupErrors=$cleanupErrors;ports=$free;remainingOwnedContainers=$owned.Count;unresolvedCreateIntents=$unresolved;ownershipReconciled=($unresolved.Count -eq 0 -and $cleanupErrors.Count -eq 0 -and $hostProof.hostDescendantsVerifiedEmpty);hostDescendantsVerifiedEmpty=$hostProof.hostDescendantsVerifiedEmpty;compiledEvidenceRetained=$true}
 if(-not $hostProof.hostDescendantsVerifiedEmpty -or $cleanupErrors.Count -gt 0 -or $unresolved.Count -ne 0 -or $owned.Count -ne 0 -or -not $free.port5562Free -or -not $free.port6396Free){throw 'Owned cleanup incomplete; do not retry'}
}
if($success){& node $verifier --verify-run $runDir;if($LASTEXITCODE -ne 0){throw 'Saved evidence verification failed'}}
