param([switch]$Execute)
$ErrorActionPreference='Stop'
$repository='C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
Set-Location -LiteralPath $repository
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
$docker=(Get-Command docker -ErrorAction Stop).Source
$node=(Get-Command node -ErrorAction Stop).Source
$apiDir=Join-Path $repository 'nest-boilerplate\nest-boilerplate'
$names=@('stressforge-s9-m6-run1-pg','stressforge-s9-m6-run1-redis','stressforge-s9-m6-run1-containment','stressforge-s9-m6-run1-parent-exit')
$query=New-Object System.Diagnostics.Process
$query.StartInfo.FileName=$docker
$query.StartInfo.Arguments='container ls --all --format {{.Names}}'
$query.StartInfo.UseShellExecute=$false;$query.StartInfo.CreateNoWindow=$true
$query.StartInfo.RedirectStandardOutput=$true;$query.StartInfo.RedirectStandardError=$true
$null=$query.Start();$stdout=$query.StandardOutput.ReadToEndAsync();$stderr=$query.StandardError.ReadToEndAsync()
if(-not $query.WaitForExit(15000)){$query.Kill();$query.WaitForExit();throw 'Read-only Docker inventory timeout; no attempt consumed'}
$query.WaitForExit();if($query.ExitCode -ne 0){throw 'Docker inventory unavailable; no attempt consumed'}
$existing=$stdout.GetAwaiter().GetResult() -split '\r?\n'
foreach($name in $names){if($existing -ccontains $name){throw "Pre-existing container $name; refusing reuse or cleanup"}}
& node $verifier --consume $protocolPath (Join-Path $PSScriptRoot 'approval.active.json')
if($LASTEXITCODE -ne 0){throw 'Exact owner receipt missing/invalid or invocation already consumed'}
New-Item -ItemType Directory -Path $runDir -ErrorAction Stop | Out-Null
$nonce=[Guid]::NewGuid().ToString('N')
$owned=@{}
$commandIndex=0
$deadline=[DateTime]::UtcNow.AddSeconds(900)
$cleanupMode=$false
$cleanupDeadline=$deadline
function Quote-Argument([string]$s){if($s -notmatch '[\s"]'){return $s};return '"'+([regex]::Replace([regex]::Replace($s,'(\\*)"','$1$1\"'),'(\\+)$','$1$1'))+'"'}
function Start-OwnedProcess([string]$File,[string[]]$Arguments,[string]$WorkingDirectory,[string]$Prefix){
 $line=($Arguments | ForEach-Object {Quote-Argument $_}) -join ' '
 Start-Process -FilePath $File -ArgumentList $line -WorkingDirectory $WorkingDirectory -WindowStyle Hidden -PassThru -RedirectStandardOutput ($Prefix+'.out.log') -RedirectStandardError ($Prefix+'.err.log')
}
function Invoke-Docker([string[]]$DockerArgs,[int[]]$AllowedCodes=@(0),[int]$TimeoutSeconds=120){
 $script:commandIndex++
 $prefix=Join-Path $runDir ('docker-'+$script:commandIndex)
 $p=Start-OwnedProcess $docker $DockerArgs $repository $prefix
 $end=[DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
 while(-not $p.WaitForExit(500)){if([DateTime]::UtcNow -gt $end -or [DateTime]::UtcNow -gt $(if($cleanupMode){$cleanupDeadline}else{$deadline})){$p.Kill();$p.WaitForExit();throw 'Owned Docker client deadline exceeded'}}
 $p.WaitForExit()
 if($AllowedCodes -notcontains $p.ExitCode){throw "Owned Docker command failed ($($p.ExitCode)); inspect $prefix.err.log"}
 Get-Content -LiteralPath ($prefix+'.out.log') -Raw
}
function Inspect-Owned([string]$id){
 $x=@((Invoke-Docker -DockerArgs @('inspect',$id)) | ConvertFrom-Json)[0]
 if($x.Id -cne $id -or $x.Config.Labels.'sf.audit' -cne $nonce){throw 'Container ownership mismatch; no destructive action'}
 return $x
}
function Create-Owned([string]$name,[string[]]$Arguments){
 $id=(Invoke-Docker -DockerArgs (@('create','--name',$name,'--label',"sf.audit=$nonce")+$Arguments)).Trim()
 if($id -notmatch '^[a-f0-9]{64}$'){throw 'Invalid newly created container ID'}
 $script:owned[$name]=$id
 $null=Inspect-Owned $id
 return $id
}
function Remove-Owned([string]$name){if($script:owned.ContainsKey($name)){$id=$script:owned[$name];$null=Inspect-Owned $id;$null=Invoke-Docker -DockerArgs @('rm','-f',$id);$script:owned.Remove($name)}}
function Save-Json([string]$name,$value){$file=Join-Path $runDir $name;if(Test-Path -LiteralPath $file){throw 'Evidence overwrite refused'};$value | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $file -Encoding UTF8}
function Run-Jest([string]$phase){
 $env:SF_M6_PHASE=$phase;$env:SF_M6_PG_DB='sf_s9_m6_run1_'+$phase
 $p=Start-OwnedProcess $node @('--max-old-space-size=768','node_modules/jest/bin/jest.js','--config','test/jest-region-lab-m6.json','--runInBand','--json',('--outputFile='+ (Join-Path $runDir ($phase+'-jest.json')))) $apiDir (Join-Path $runDir $phase)
 try{while(-not $p.WaitForExit(250)){
  if([DateTime]::UtcNow -gt $deadline){throw 'INV-03 wall budget exhausted'}
  $request=Join-Path $runDir 'request-db-restart.json'
  if($phase -eq 'phaseb' -and (Test-Path -LiteralPath $request) -and -not (Test-Path -LiteralPath (Join-Path $runDir 'db-stopped.json'))){
   $req=Get-Content -LiteralPath $request -Raw | ConvertFrom-Json
   if($req.action -cne 'RESTART_OWNED_POSTGRES' -or $req.runId -cne $protocol.runId){throw 'Invalid restart handshake'}
   $id=$owned[$names[0]];$null=Inspect-Owned $id;$null=Invoke-Docker -DockerArgs @('stop','--time','1',$id)
   Save-Json 'db-stopped.json' @{stopped=$true;id=$id}
   $end=[DateTime]::UtcNow.AddSeconds(20)
   while(-not (Test-Path -LiteralPath (Join-Path $runDir 'db-outage-observed.json'))){if([DateTime]::UtcNow -gt $end){throw 'DB outage observation missing'};Start-Sleep -Milliseconds 100}
   $null=Invoke-Docker -DockerArgs @('start',$id)
   $ready=$false
   for($i=0;$i -lt 30;$i++){try{$null=Invoke-Docker -DockerArgs @('exec',$id,'pg_isready','-U','sf_s9_m6','-d','postgres');$ready=$true;break}catch{Start-Sleep -Seconds 1}}
   if(-not $ready){throw 'Restarted isolated PG not ready'}
   Save-Json 'db-restarted.json' @{ready=$true;id=$id}
  }
 }}finally{if(-not $p.HasExited){$p.Kill();$p.WaitForExit()}}
 $p.WaitForExit()
 if($p.ExitCode -ne 0){throw "E2E $phase failed; no retry"}
}
$success=$false
try{
 Save-Json 'host-preflight.json' @{availableMiB=[math]::Floor($os.FreePhysicalMemory/1024);logicalCpus=$cpu.NumberOfLogicalProcessors;ac=$ac;ownerContainersUntouched=$true}
 $kind=(Invoke-Docker -DockerArgs @('info','--format','{{.OSType}}')).Trim();if($kind -ne 'linux'){throw 'Linux Docker engine required'}
 $pg=Create-Owned $names[0] @('--memory','512m','--publish','127.0.0.1:5562:5432','-e','POSTGRES_USER=sf_s9_m6','-e','POSTGRES_PASSWORD=sf_s9_m6_isolated_pass','-e','POSTGRES_DB=postgres',$protocol.images.postgres)
 $redis=Create-Owned $names[1] @('--memory','256m','--publish','127.0.0.1:6396:6379',$protocol.images.redis,'redis-server','--save','','--appendonly','no','--maxmemory','96mb')
 $null=Invoke-Docker -DockerArgs @('start',$pg,$redis)
 $ready=$false
 for($i=0;$i -lt 30;$i++){try{$null=Invoke-Docker -DockerArgs @('exec',$pg,'pg_isready','-U','sf_s9_m6','-d','postgres');$ready=$true;break}catch{Start-Sleep -Seconds 1}}
 if(-not $ready){throw 'Isolated PG readiness failed'}
 $env:SF_M6_PG_HOST='127.0.0.1';$env:SF_M6_PG_PORT='5562';$env:SF_M6_PG_USER='sf_s9_m6';$env:SF_M6_PG_PASSWORD='sf_s9_m6_isolated_pass';$env:SF_M6_AUDIT_DIR=$runDir
 Run-Jest 'phasea'
 Run-Jest 'phaseb'
 Remove-Owned $names[0];Remove-Owned $names[1]
 $compiled=Join-Path $runDir 'compiled-dist'
 $compiler=Start-OwnedProcess $node @('--max-old-space-size=768',(Join-Path $PSScriptRoot 'compile-isolated-dist.mjs'),$compiled) $repository (Join-Path $runDir 'compile')
 if(-not $compiler.WaitForExit(240000)){$compiler.Kill();$compiler.WaitForExit();throw 'Isolated compilation timeout'}
 $compiler.WaitForExit()
 if([DateTime]::UtcNow -gt $deadline){throw 'INV-03 compilation exceeded original invocation deadline'}
 if($compiler.ExitCode -ne 0){throw 'Isolated compilation failed'}
 $out=Join-Path $runDir 'phase-c-out';New-Item -ItemType Directory -Path $out -ErrorAction Stop | Out-Null
 $common=@('--init','--user','1000:1000','--read-only','--memory','256m','--memory-swap','256m','--pids-limit','32','--cpus','1','--cap-drop','ALL','--security-opt','no-new-privileges:true','--network','none','--cgroupns','private','--tmpfs','/tmp:size=16m,noexec,nosuid,nodev','--mount',"type=bind,source=$compiled\worker,target=/app/dist,readonly",'--mount',"type=bind,source=$out,target=/out",'-e','REGION_LAB_REQUIRE_OS_CONTAINMENT=true','-e','REGION_LAB_WORKER_ISOLATED=true')
 $cid=Create-Owned $names[2] ($common+@('--mount',"type=bind,source=$apiDir\test\verify-m6-os-containment.mjs,target=/app/verify.mjs,readonly",'--mount',"type=bind,source=$apiDir\test\fixtures\region-worker-m6-fault.cjs,target=/app/fault.cjs,readonly",'-e','SF_M6_DIST_ROOT=/app/dist','-e','SF_M6_FAULT_FIXTURE=/app/fault.cjs','-e','SF_M6_EXAMPLES_PATH=/unused','-e','SF_M6_CONTAINMENT_OUT=/out/os-containment.json',$protocol.images.node,'node','--max-old-space-size=64','/app/verify.mjs'))
 $null=Invoke-Docker -DockerArgs @('start','-a',$cid)
 $state=Inspect-Owned $cid
 if($state.State.Running -or $state.State.Pid -ne 0 -or $state.State.ExitCode -ne 0){throw 'Containment container not cleanly stopped'}
 Save-Json 'containment-container-state.json' @{id=$cid;running=$state.State.Running;pid=$state.State.Pid;exitCode=$state.State.ExitCode;memory=$state.HostConfig.Memory;pids=$state.HostConfig.PidsLimit}
 Remove-Owned $names[2]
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
 $cleanupErrors=@()
 foreach($name in $names){try{Remove-Owned $name}catch{$cleanupErrors+=$_.Exception.Message}}
 $free=@{};foreach($port in @(5562,6396)){$free["port${port}Free"]= -not [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)}
 Save-Json 'teardown.json' @{cleanupErrors=$cleanupErrors;ports=$free;remainingOwnedContainers=$owned.Count;compiledEvidenceRetained=$true}
 if($cleanupErrors.Count -gt 0 -or $owned.Count -ne 0 -or -not $free.port5562Free -or -not $free.port6396Free){throw 'Owned cleanup incomplete; do not retry'}
}
if($success){& node $verifier --verify-run $runDir;if($LASTEXITCODE -ne 0){throw 'Saved evidence verification failed'}}
