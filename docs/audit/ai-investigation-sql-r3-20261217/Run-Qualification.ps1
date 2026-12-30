param([switch]$Execute)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'OwnedHostCleanup.ps1')
$taskRepo=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$taskBackend=Join-Path $taskRepo 'nest-boilerplate\nest-boilerplate'
$taskTools=Join-Path $taskBackend 'test\investigation-qualification-i2-r3'
$taskNode=(Get-Command node -ErrorAction Stop).Source
$taskPgBin='C:\Program Files\PostgreSQL\17\bin'
$taskPacket=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'packet.json') -Raw | ConvertFrom-Json
$taskRegistration=$taskPacket.registration
$taskRunId=$taskRegistration.runId
if($taskRunId -notmatch '^investigation-i2-[a-f0-9]{32}$'){throw 'INVALID_REGISTERED_RUN_ID'}
$taskRun=Join-Path $PSScriptRoot ('runs\'+$taskRunId)
$taskTempBase=[IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$taskCluster=Join-Path $taskTempBase ('stressforge-'+$taskRunId)
$taskData=Join-Path $taskCluster 'data'
$taskConfig=Join-Path $taskRun 'config.json'
$taskActorIds=@{};$taskSupervisorIds=@{}
$taskPgStarted=$false;$taskBrowserStarted=$false;$taskFailure=$null
$taskCleanup=@{hostProcessesStopped=$true;browserStopped=$true;postgresStopped=$true;clusterDirectoryRemoved=$false}
$taskCheck=Join-Path $taskTools 'check.cjs'
$taskVerified=& $taskNode --max-old-space-size=128 $taskCheck --verify
if($LASTEXITCODE -ne 0){throw 'PACKET_VERIFICATION_FAILED_NO_ATTEMPT'}
Write-Output $taskVerified
if($Execute){& $taskNode --max-old-space-size=64 $taskCheck --approval;if($LASTEXITCODE -ne 0){throw 'NEW_ATTEMPT_AUTHORIZATION_REQUIRED_NO_ATTEMPT_CONSUMED'}}
$taskEligibility=$true
1..3 | ForEach-Object {
 $sample=& $taskNode --max-old-space-size=64 $taskCheck --resources
 if($LASTEXITCODE -ne 0){throw 'RESOURCE_QUERY_FAILED_NO_ATTEMPT'}
 $resource=$sample | ConvertFrom-Json
 Write-Host ('Advisory {0}/3: RAM {1} MiB; required 2048 MiB; CPUs {2}; required 4.' -f $_,$resource.availableMiB,$resource.logicalCpus)
 if($resource.availableMiB -lt 2048 -or $resource.logicalCpus -lt 4){$taskEligibility=$false}
 if($_ -lt 3){Start-Sleep -Seconds 2}
}
if(-not $taskEligibility){if($Execute){throw 'HOST_INELIGIBLE_NO_ATTEMPT_CONSUMED'};Write-Host 'Prepared packet verified; host is ineligible. No attempt consumed and nothing was started.';return}
foreach($port in @(55443,55444,55445,55446)){$listener=New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback,$port);try{$listener.Start()}finally{$listener.Stop()}}
if(-not $Execute){Write-Host 'Eligibility advisory passed. No attempt consumed and nothing was started.';return}
if((Test-Path -LiteralPath $taskRun) -or (Test-Path -LiteralPath $taskCluster)){throw 'REGISTERED_RUN_OR_TEMP_ALREADY_EXISTS_NO_RETRY'}
$attempt=Join-Path $PSScriptRoot 'attempt.json'
$attemptStream=New-Object IO.FileStream($attempt,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
try{$attemptBytes=[Text.Encoding]::UTF8.GetBytes((@{runId=$taskRunId;packetSha256=(Get-FileHash -LiteralPath (Join-Path $PSScriptRoot 'packet.json') -Algorithm SHA256).Hash.ToLowerInvariant();startedAt=[DateTime]::UtcNow.ToString('o');attemptConsumed=$true}|ConvertTo-Json));$attemptStream.Write($attemptBytes,0,$attemptBytes.Length)}finally{$attemptStream.Dispose()}
New-Item -ItemType Directory -Path $taskRun -ErrorAction Stop | Out-Null
function Invoke-TaskProcess([string]$Exe, [string[]]$Arguments, [string]$Label, [int]$Seconds) {
  if($Label -notmatch '^[a-z][a-z0-9-]{0,63}$') { throw 'INVALID_PROCESS_LABEL' }
  $jobFile = Join-Path $taskRun ($Label + '.job.json')
  $receiptFile = Join-Path $taskRun ($Label + '.process.json')
  if(Test-Path -LiteralPath $jobFile) { throw 'PROCESS_JOB_ALREADY_EXISTS' }
  @{ exe=$Exe; args=@($Arguments); workingDirectory=$taskRun; label=$Label; seconds=$Seconds } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $jobFile -Encoding ASCII
  $supervisor = Join-Path $taskBackend 'test\investigation-integration\process-supervisor-r2.cjs'
  $info = New-Object Diagnostics.ProcessStartInfo
  $info.FileName = $taskNode
  $info.Arguments = '--max-old-space-size=128 "' + $supervisor + '" "' + $jobFile + '"'
  $info.WorkingDirectory = $taskRun
  $info.UseShellExecute = $false; $info.CreateNoWindow = $true; $info.WindowStyle = 'Hidden'
  $info.RedirectStandardOutput = $false; $info.RedirectStandardError = $false
  $info.EnvironmentVariables.Clear()
  foreach($name in @('SystemRoot','WINDIR','COMSPEC')) { $value = [Environment]::GetEnvironmentVariable($name); if($value) { $info.EnvironmentVariables[$name] = $value } }
  $info.EnvironmentVariables['PATH'] = [Environment]::GetEnvironmentVariable('PATH','Machine')
  $info.EnvironmentVariables['TEMP'] = $taskTempBase; $info.EnvironmentVariables['TMP'] = $taskTempBase
  $info.EnvironmentVariables['NODE_ENV'] = 'test'
  $info.EnvironmentVariables['DB_HOST'] = '127.0.0.1'; $info.EnvironmentVariables['DB_PORT'] = '55443'
  $info.EnvironmentVariables['DB_USER'] = 'sf_i2_fixture'; $info.EnvironmentVariables['DB_PASSWORD'] = 'fixture-only'; $info.EnvironmentVariables['DB_DATABASE'] = 'sf_investigation_i2_fixture'
  $info.EnvironmentVariables['JWT_ACCESS_SECRET'] = 'isolated-investigation-fixture-secret-0123456789abcdef'
  $info.EnvironmentVariables['JWT_REFRESH_SECRET'] = 'isolated-refresh-fixture-secret-0123456789abcdef'
  $info.EnvironmentVariables['AI_ENABLED'] = 'false'; $info.EnvironmentVariables['AI_INVESTIGATION_ENABLED'] = 'false'
  $info.EnvironmentVariables['AI_FEATURES'] = ''; $info.EnvironmentVariables['AI_EXPLANATIONS'] = 'false'
  $info.EnvironmentVariables['CORS_ORIGINS'] = 'http://127.0.0.1:55445'; $info.EnvironmentVariables['FRONTEND_URL'] = 'http://127.0.0.1:55445'
  $info.EnvironmentVariables['PORT'] = '55444'; $info.EnvironmentVariables['REDIS_PORT'] = '55447'
  $process = New-Object Diagnostics.Process; $process.StartInfo = $info
  try {
    if(-not $process.Start()) { throw 'SUPERVISOR_START_FAILED' }
    if(-not $process.WaitForExit(($Seconds + 5) * 1000)) {
      $process.Kill()
      if(-not $process.WaitForExit(2000)) { throw 'SUPERVISOR_TERMINATION_UNVERIFIED' }
      throw ('SUPERVISOR_DEADLINE:' + $Label)
    }
    if(-not (Test-Path -LiteralPath $receiptFile)) { throw ('PROCESS_RECEIPT_MISSING:' + $Label) }
    $receipt = Get-Content -LiteralPath $receiptFile -Raw | ConvertFrom-Json
    if($receipt.format -ne 'SF_FILE_SUPERVISOR_R2' -or $receipt.label -ne $Label -or $receipt.supervisorPid -ne $process.Id -or $receipt.executable -ne $Exe) { throw 'PROCESS_RECEIPT_MISMATCH' }
    if($receipt.status -eq 'TIMED_OUT' -or $receipt.status -eq 'OUTPUT_LIMIT') { throw ($receipt.status + ':' + $Label) }
    if($receipt.status -eq 'SPAWN_FAILED') { throw ('PROCESS_SPAWN_FAILED:' + $Label) }
    if($receipt.status -eq 'FAILED' -and ($null -eq $receipt.exitCode -or $receipt.exitCode -eq 0)) { throw 'PROCESS_FAILURE_MISMATCH' }
    if($receipt.status -eq 'SUCCEEDED' -and ($receipt.exitCode -ne 0 -or $process.ExitCode -ne 0)) { throw 'PROCESS_SUCCESS_MISMATCH' }
    if($receipt.status -notin @('SUCCEEDED','FAILED','SPAWN_FAILED')) { throw 'PROCESS_TERMINAL_STATE_UNVERIFIED' }
    return [int]$receipt.exitCode
  } finally {
    if(Test-Path -LiteralPath $receiptFile) {
      $terminalReceipt = Get-Content -LiteralPath $receiptFile -Raw | ConvertFrom-Json
      if($terminalReceipt.childPid -and $terminalReceipt.status -notin @('SUCCEEDED','FAILED','SPAWN_FAILED')) {
        $nativeChild = Get-CimInstance Win32_Process -Filter ('ProcessId=' + [int]$terminalReceipt.childPid) -ErrorAction Stop
        $normalized = if($nativeChild.CommandLine) { $nativeChild.CommandLine.Replace('/','\').ToLowerInvariant() } else { '' }
        $ownedArguments = $normalized.Contains($taskRun.Replace('/','\').ToLowerInvariant()) -or ($taskData -and $normalized.Contains($taskData.Replace('/','\').ToLowerInvariant()))
        if($nativeChild -and $nativeChild.ParentProcessId -eq $terminalReceipt.supervisorPid -and $nativeChild.ExecutablePath -eq $Exe -and $ownedArguments) {
          Stop-Process -Id ([int]$terminalReceipt.childPid) -Force -ErrorAction Stop
          $nativeRemaining = Get-Process -Id ([int]$terminalReceipt.childPid) -ErrorAction SilentlyContinue
          if($nativeRemaining -and -not $nativeRemaining.WaitForExit(2000)) { throw 'OWNED_NATIVE_CHILD_STOP_UNVERIFIED' }
        }
      }
    }
    if($Label -in @('sqlhttp','browser') -and (Test-Path -LiteralPath $receiptFile)) {
      $observedReceipt = Get-Content -LiteralPath $receiptFile -Raw | ConvertFrom-Json
      if($observedReceipt.format -eq 'SF_FILE_SUPERVISOR_R2') { $script:taskActorIds[$Label] = $observedReceipt.childPid; $script:taskSupervisorIds[$Label] = $observedReceipt.supervisorPid }
    }
    $process.Dispose()
  }
}

try {
 New-Item -ItemType Directory -Path $taskCluster -ErrorAction Stop | Out-Null
 @{scope='AI_INVESTIGATION_I2_QUALIFICATION';runId=$taskRunId}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $taskCluster 'ownership.json') -Encoding ASCII
 @{runId=$taskRunId;clusterRoot=$taskCluster;pgPort=55443;httpPort=55444;uiPort=55445;browserPort=55446;database='sf_investigation_i2_fixture';user='sf_i2_fixture';host='127.0.0.1';utcDay=[DateTime]::UtcNow.ToString('yyyy-MM-dd');startedAt=[DateTime]::UtcNow.ToString('o')}|ConvertTo-Json|Set-Content -LiteralPath $taskConfig -Encoding ASCII
 Write-Host 'Starting one owned qualification: SQL/HTTP first, then actual-component Chromium. Live model calls stay blocked. No retry.'
 if((Invoke-TaskProcess (Join-Path $taskPgBin 'initdb.exe') @('-D',$taskData,'-U','sf_i2_fixture','-A','trust','--no-locale','--encoding=UTF8') 'initdb' 45) -ne 0){throw 'INITDB_FAILED'}
 $taskPgStarted=$true
 $options='-p 55443 -h 127.0.0.1 -c shared_buffers=16MB -c max_connections=8 -c work_mem=1MB -c maintenance_work_mem=16MB'
 if((Invoke-TaskProcess (Join-Path $taskPgBin 'pg_ctl.exe') @('-D',$taskData,'-l',(Join-Path $taskRun 'postgres.log'),'-w','-t','15','start','-o',$options) 'postgres-start' 20) -ne 0){throw 'OWNED_POSTGRES_START_FAILED'}
 if((Invoke-TaskProcess $taskNode @('--max-old-space-size=384',(Join-Path $taskTools 'sql-http.cjs'),$taskConfig) 'sqlhttp' 180) -ne 0){throw 'SQL_HTTP_QUALIFICATION_FAILED_NO_RETRY'}
 $sql=Get-Content -LiteralPath (Join-Path $taskRun 'sqlhttp-result.json') -Raw|ConvertFrom-Json
 if($sql.status -ne 'PASSED' -or $sql.resourceFailure -or -not $sql.hostCleanupVerified){throw 'SQL_HTTP_EVIDENCE_INCOMPLETE'}
 Write-Host 'SQL/HTTP phase passed. Starting a fresh API process and isolated Edge profile for the actual review component.'
 $taskBrowserStarted=$true
 if((Invoke-TaskProcess $taskNode @('--max-old-space-size=256',(Join-Path $taskTools 'browser.cjs'),$taskConfig) 'browser' 150) -ne 0){throw 'BROWSER_QUALIFICATION_FAILED_NO_RETRY'}
 $browser=Get-Content -LiteralPath (Join-Path $taskRun 'browser-result.json') -Raw|ConvertFrom-Json
 if($browser.status -ne 'PASSED' -or $browser.resourceFailure -or -not $browser.browserCleanupVerified -or -not $browser.hostCleanupVerified){throw 'BROWSER_EVIDENCE_INCOMPLETE'}
} catch {$taskFailure=$_.Exception.Message}
finally {
 foreach($phase in @('sqlhttp','browser')) {
  if($taskActorIds.ContainsKey($phase)) {
   try {
    $actor=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$taskActorIds[$phase]) -OperationTimeoutSec 5 -ErrorAction Stop
    if($actor){if($actor.ParentProcessId -ne $taskSupervisorIds[$phase] -or $actor.ExecutablePath -ne $taskNode -or -not $actor.CommandLine.Contains($taskConfig)){throw 'ACTOR_IDENTITY_MISMATCH'};Stop-Process -Id ([int]$taskActorIds[$phase]) -Force -ErrorAction Stop}
    $receipt=Join-Path $taskRun ($phase+'-host-pids.json')
    if(Test-Path -LiteralPath $receipt){$hosts=@(Get-Content -LiteralPath $receipt -Raw|ConvertFrom-Json);Confirm-OwnedHostCleanup -Receipts $hosts -RunnerId $taskActorIds[$phase] -NodeExecutable $taskNode -HostScript (Join-Path $taskTools 'host.cjs') -ConfigFile $taskConfig|Out-Null}
   }catch{$taskCleanup.hostProcessesStopped=$false;if(-not $taskFailure){$taskFailure='OWNED_HOST_CLEANUP_UNVERIFIED'}}
  }
 }
 if($taskBrowserStarted){
  try {
   $browserReceipt=Join-Path $taskRun 'browser-process.json'
   if(Test-Path -LiteralPath $browserReceipt){
    $owned=Get-Content -LiteralPath $browserReceipt -Raw|ConvertFrom-Json
    $profile=[IO.Path]::GetFullPath($owned.profile)
    if(-not $profile.StartsWith($taskCluster+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'BROWSER_PROFILE_OUTSIDE_OWNED_TEMP'}
    $observed=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$owned.pid) -OperationTimeoutSec 5 -ErrorAction Stop
    if($observed){if($observed.ParentProcessId -ne $owned.parentPid -or $observed.ExecutablePath -ne $owned.executable -or -not $observed.CommandLine.Contains($profile)){throw 'BROWSER_IDENTITY_MISMATCH'};Stop-Process -Id ([int]$owned.pid) -Force -ErrorAction Stop;$taskCleanup.browserStopped=$false}
   }
   $browserCleanup=Get-Content -LiteralPath (Join-Path $taskRun 'browser-cleanup.json') -Raw|ConvertFrom-Json
   if(-not $browserCleanup.browserCleanupVerified -or -not $browserCleanup.uiCleanupVerified){throw 'BROWSER_NORMAL_CLEANUP_UNVERIFIED'}
  }catch{$taskCleanup.browserStopped=$false;if(-not $taskFailure){$taskFailure='BROWSER_CLEANUP_UNVERIFIED'}}
 }
 if($taskPgStarted){try{
  $stop=Invoke-TaskProcess (Join-Path $taskPgBin 'pg_ctl.exe') @('-D',$taskData,'-w','-t','5','stop','-m','fast') 'postgres-stop-fast' 8
  if($stop -ne 0 -and (Test-Path -LiteralPath (Join-Path $taskData 'postmaster.pid'))){$stop=Invoke-TaskProcess (Join-Path $taskPgBin 'pg_ctl.exe') @('-D',$taskData,'-w','-t','5','stop','-m','immediate') 'postgres-stop-immediate' 8}
  if(Test-Path -LiteralPath (Join-Path $taskData 'postmaster.pid')){throw 'POSTGRES_STILL_RUNNING'}
 }catch{$taskCleanup.postgresStopped=$false;if(-not $taskFailure){$taskFailure='OWNED_POSTGRES_CLEANUP_UNVERIFIED'}}}
 if((Test-Path -LiteralPath $taskCluster) -and $taskCleanup.hostProcessesStopped -and $taskCleanup.browserStopped -and $taskCleanup.postgresStopped){try{
  $resolved=(Resolve-Path -LiteralPath $taskCluster -ErrorAction Stop).ProviderPath.TrimEnd('\')
  if($resolved -ne $taskCluster -or [IO.Path]::GetDirectoryName($resolved) -ne $taskTempBase -or [IO.Path]::GetFileName($resolved) -ne ('stressforge-'+$taskRunId)){throw 'EXACT_TEMP_SCOPE_MISMATCH'}
  $marker=Get-Content -LiteralPath (Join-Path $resolved 'ownership.json') -Raw|ConvertFrom-Json
  if($marker.scope -ne 'AI_INVESTIGATION_I2_QUALIFICATION' -or $marker.runId -ne $taskRunId){throw 'TEMP_MARKER_MISMATCH'}
  $stack=New-Object Collections.Generic.Stack[string];$stack.Push($resolved)
  while($stack.Count){$next=$stack.Pop();$entry=Get-Item -LiteralPath $next -Force -ErrorAction Stop;if($entry.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'REPARSE_POINT_REFUSED'};if($entry.PSIsContainer){foreach($item in @(Get-ChildItem -LiteralPath $entry.FullName -Force -ErrorAction Stop)){$stack.Push($item.FullName)}}}
  $matching=@(Get-CimInstance Win32_Process -OperationTimeoutSec 5 -ErrorAction Stop|Where-Object {$_.CommandLine -and ($_.CommandLine.IndexOf($resolved,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or $_.CommandLine.IndexOf($taskConfig,[StringComparison]::OrdinalIgnoreCase) -ge 0)})
  if($matching.Count){throw 'OWNED_PROCESS_STILL_PRESENT'}
  Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction Stop
  if(Test-Path -LiteralPath $resolved){throw 'TEMP_REMOVAL_UNVERIFIED'}
  $taskCleanup.clusterDirectoryRemoved=$true
 }catch{if(-not $taskFailure){$taskFailure='OWNED_TEMP_CLEANUP_UNVERIFIED'}}}
 @{scope='I2_ISOLATED_QUALIFICATION';failure=$taskFailure;cleanup=$taskCleanup;liveModelRequests=0;featureComplete=$false;productionCalibrated=$false;runId=$taskRunId}|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $taskRun 'launcher-result.json') -Encoding ASCII
 & $taskNode --max-old-space-size=128 $taskCheck --seal-run $taskRun
 if($LASTEXITCODE -ne 0 -and -not $taskFailure){$taskFailure='SAVED_RUN_VERIFICATION_FAILED'}
}
Write-Host ('Evidence: '+$taskRun)
if($taskFailure){throw ($taskFailure+'; preserve evidence, do not retry.')}
Write-Host 'Isolated qualification and cleanup passed. This does not activate AI or qualify a complete Next.js production deployment.'
