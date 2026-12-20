param([switch]$Execute)
$ErrorActionPreference = 'Stop'
$taskRepo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$taskBackend = Join-Path $taskRepo 'nest-boilerplate\nest-boilerplate'
$taskTools = Join-Path $taskBackend 'test\investigation-integration'
$taskNode = (Get-Command node -ErrorAction Stop).Source
$taskPgBin = 'C:\Program Files\PostgreSQL\17\bin'
$taskRunId = 'investigation-i1-' + [guid]::NewGuid().ToString('N')
$taskRun = Join-Path (Join-Path $taskRepo 'docs\audit\ai-investigation-integration-20261217') ('runs\' + $taskRunId)
$taskTempBase = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$taskCluster = Join-Path $taskTempBase ('stressforge-' + $taskRunId)
$taskData = Join-Path $taskCluster 'data'
$taskConfig = Join-Path $taskRun 'config.json'
$taskRunnerId = $null
$taskRunnerSupervisorId = $null
$taskPgStarted = $false
$taskFailure = $null
$taskCleanup = @{ hostProcessesStopped = $true; postgresStopped = $true; clusterDirectoryRemoved = $false }
New-Item -ItemType Directory -Path $taskRun -ErrorAction Stop | Out-Null
function Invoke-TaskProcess([string]$Exe, [string[]]$Arguments, [string]$Label, [int]$Seconds) {
  if($Label -notmatch '^[a-z][a-z0-9-]{0,63}$') { throw 'INVALID_PROCESS_LABEL' }
  $jobFile = Join-Path $taskRun ($Label + '.job.json')
  $receiptFile = Join-Path $taskRun ($Label + '.process.json')
  if(Test-Path -LiteralPath $jobFile) { throw 'PROCESS_JOB_ALREADY_EXISTS' }
  @{ exe=$Exe; args=@($Arguments); workingDirectory=$taskRun; label=$Label; seconds=$Seconds } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $jobFile -Encoding ASCII
  $supervisor = Join-Path $taskTools 'process-supervisor-r2.cjs'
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
  $info.EnvironmentVariables['DB_HOST'] = '127.0.0.1'; $info.EnvironmentVariables['DB_PORT'] = '55439'
  $info.EnvironmentVariables['DB_USER'] = 'sf_i1_fixture'; $info.EnvironmentVariables['DB_PASSWORD'] = 'fixture-only'; $info.EnvironmentVariables['DB_DATABASE'] = 'sf_investigation_i1'
  $info.EnvironmentVariables['JWT_ACCESS_SECRET'] = 'isolated-investigation-fixture-secret-0123456789abcdef'
  $info.EnvironmentVariables['JWT_REFRESH_SECRET'] = 'isolated-refresh-fixture-secret-0123456789abcdef'
  $info.EnvironmentVariables['AI_ENABLED'] = 'false'; $info.EnvironmentVariables['AI_INVESTIGATION_ENABLED'] = 'false'
  $info.EnvironmentVariables['AI_FEATURES'] = ''; $info.EnvironmentVariables['AI_EXPLANATIONS'] = 'false'
  $info.EnvironmentVariables['PORT'] = '55440'; $info.EnvironmentVariables['REDIS_PORT'] = '55441'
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
    if($Label -eq 'integration' -and (Test-Path -LiteralPath $receiptFile)) {
      $observedReceipt = Get-Content -LiteralPath $receiptFile -Raw | ConvertFrom-Json
      if($observedReceipt.format -eq 'SF_FILE_SUPERVISOR_R2') { $script:taskRunnerId = $observedReceipt.childPid; $script:taskRunnerSupervisorId = $observedReceipt.supervisorPid }
    }
    $process.Dispose()
  }
}
function Assert-TaskResources([string]$Label) {
  $code = Invoke-TaskProcess $taskNode @('--max-old-space-size=128',(Join-Path $taskTools 'check-r3.cjs'),'--resources') $Label 10
  if($code -ne 0) { throw 'RESOURCE_QUERY_FAILED' }
  $sample = Get-Content -LiteralPath (Join-Path $taskRun ($Label + '.stdout.log')) -Raw | ConvertFrom-Json
  Write-Host ('Available RAM: {0} MiB; required: 2048 MiB; CPUs: {1}' -f $sample.availableMiB,$sample.logicalCpus)
  if($sample.availableMiB -lt 2048 -or $sample.logicalCpus -lt 4) { throw 'HOST_INELIGIBLE_NO_TEST_EXECUTION' }
}
try {
  if((Invoke-TaskProcess $taskNode @('--max-old-space-size=128',(Join-Path $taskTools 'check.cjs'),'--verify') 'pins' 30) -ne 0) { throw 'SOURCE_OR_INSTALLED_BINARY_PIN_MISMATCH' }
  1..3 | ForEach-Object { Assert-TaskResources ('resource-' + $_); if($_ -lt 3) { Start-Sleep -Seconds 2 } }
  foreach($port in @(55439,55440)) {
    $listener = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback,$port)
    try { $listener.Start() } finally { $listener.Stop() }
  }
  if(-not $Execute) { Write-Host 'Preflight passed. Nothing was started. Use -Execute for the authorized isolated checks.'; return }
  if(Test-Path -LiteralPath $taskCluster) { throw 'TEMP_CLUSTER_ALREADY_EXISTS' }
  New-Item -ItemType Directory -Path $taskCluster | Out-Null
  @{ scope='AI_INVESTIGATION_INTEGRATION'; runId=$taskRunId } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $taskCluster 'ownership.json') -Encoding ASCII
  @{ runId=$taskRunId; clusterRoot=$taskCluster; pgPort=55439; httpPort=55440; host='127.0.0.1'; user='sf_i1_fixture'; database='sf_investigation_i1' } | ConvertTo-Json | Set-Content -LiteralPath $taskConfig -Encoding ASCII
  Write-Host 'Initializing a fresh temporary PostgreSQL cluster. No Docker or owner database is used.'
  if((Invoke-TaskProcess (Join-Path $taskPgBin 'initdb.exe') @('-D',$taskData,'-U','sf_i1_fixture','-A','trust','--no-locale','--encoding=UTF8') 'initdb' 45) -ne 0) { throw 'ISOLATED_INITDB_FAILED' }
  $taskPgStarted = $true
  $options = '-p 55439 -h 127.0.0.1 -c shared_buffers=16MB -c max_connections=8 -c work_mem=1MB -c maintenance_work_mem=16MB'
  if((Invoke-TaskProcess (Join-Path $taskPgBin 'pg_ctl.exe') @('-D',$taskData,'-l',(Join-Path $taskRun 'postgres.log'),'-w','-t','15','start','-o',$options) 'postgres-start' 20) -ne 0) { throw 'ISOLATED_POSTGRES_START_FAILED' }
  Assert-TaskResources 'resource-after-postgres'
  Write-Host 'Running bounded SQL/HTTP checks, real workers and one test API restart. Keep this window open.'
  $code = Invoke-TaskProcess $taskNode @('--max-old-space-size=384',(Join-Path $taskTools 'run-r3.cjs'),$taskConfig) 'integration' 190
  if($code -ne 0) { throw 'INTEGRATION_FAILED_PRESERVE_EVIDENCE' }
  $result = Get-Content -LiteralPath (Join-Path $taskRun 'result.json') -Raw | ConvertFrom-Json
  if($result.status -ne 'INTEGRATION_PASSED' -or $result.resourceFailure -or @($result.tests | Where-Object status -eq 'PASS').Count -ne 12) { throw 'INCOMPLETE_INTEGRATION_EVIDENCE' }
} catch { $taskFailure = $_.Exception.Message }
finally {
  try {
    if($taskRunnerId) {
      $runnerProcess = Get-CimInstance Win32_Process -Filter ('ProcessId=' + [int]$taskRunnerId) -ErrorAction Stop
      if($runnerProcess -and $runnerProcess.ParentProcessId -eq $taskRunnerSupervisorId -and $runnerProcess.ExecutablePath -eq $taskNode -and $runnerProcess.CommandLine.Contains($taskConfig) -and $runnerProcess.CommandLine.Contains((Join-Path $taskTools 'run-r3.cjs'))) {
        Stop-Process -Id ([int]$taskRunnerId) -Force -ErrorAction Stop
        $runnerRemaining = Get-Process -Id ([int]$taskRunnerId) -ErrorAction SilentlyContinue
        if($runnerRemaining -and -not $runnerRemaining.WaitForExit(5000)) { throw 'OWNED_RUNNER_STOP_UNVERIFIED' }
      }
    }
    if($taskRunnerId -and (Test-Path -LiteralPath (Join-Path $taskRun 'host-pids.json'))) {
      foreach($owned in @(Get-Content -LiteralPath (Join-Path $taskRun 'host-pids.json') -Raw | ConvertFrom-Json)) {
        if($owned.parentPid -ne $taskRunnerId -or $owned.config -ne $taskConfig -or $owned.script -ne (Join-Path $taskTools 'host-r3.cjs')) { throw 'HOST_PID_RECEIPT_MISMATCH' }
        $observed = Get-CimInstance Win32_Process -Filter ('ProcessId=' + [int]$owned.pid) -ErrorAction Stop
        if($observed -and $observed.ParentProcessId -eq $taskRunner.Id -and $observed.CommandLine.Contains($taskConfig) -and $observed.CommandLine.Contains((Join-Path $taskTools 'host-r3.cjs'))) {
          Stop-Process -Id ([int]$owned.pid) -Force -ErrorAction Stop
          $stopped = Get-Process -Id ([int]$owned.pid) -ErrorAction SilentlyContinue
          if($stopped -and -not $stopped.WaitForExit(5000)) { throw 'OWNED_HOST_STOP_TIMEOUT' }
        }
      }
    }
  } catch { $taskCleanup.hostProcessesStopped = $false; if(-not $taskFailure) { $taskFailure = 'OWNED_HOST_CLEANUP_UNVERIFIED' } }
  if($taskPgStarted) {
    try {
      $stop = Invoke-TaskProcess (Join-Path $taskPgBin 'pg_ctl.exe') @('-D',$taskData,'-w','-t','5','stop','-m','fast') 'postgres-stop-fast' 8
      if($stop -ne 0 -and (Test-Path -LiteralPath (Join-Path $taskData 'postmaster.pid'))) {
        $stop = Invoke-TaskProcess (Join-Path $taskPgBin 'pg_ctl.exe') @('-D',$taskData,'-w','-t','5','stop','-m','immediate') 'postgres-stop-immediate' 8
      }
      if(Test-Path -LiteralPath (Join-Path $taskData 'postmaster.pid')) { throw 'POSTGRES_STOP_UNVERIFIED' }
    } catch { $taskCleanup.postgresStopped = $false; if(-not $taskFailure) { $taskFailure = 'OWNED_POSTGRES_CLEANUP_UNVERIFIED' } }
  }
  if((Test-Path -LiteralPath $taskCluster) -and $taskCleanup.postgresStopped -and $taskCleanup.hostProcessesStopped) {
    try {
      $resolved = (Resolve-Path -LiteralPath $taskCluster).Path
      $marker = Get-Content -LiteralPath (Join-Path $resolved 'ownership.json') -Raw | ConvertFrom-Json
      if([IO.Path]::GetDirectoryName($resolved) -ne $taskTempBase -or [IO.Path]::GetFileName($resolved) -ne ('stressforge-' + $taskRunId) -or $marker.runId -ne $taskRunId -or $marker.scope -ne 'AI_INVESTIGATION_INTEGRATION' -or ((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'TEMP_CLEANUP_OWNERSHIP_MISMATCH' }
      Remove-Item -LiteralPath $resolved -Recurse -Force
      $taskCleanup.clusterDirectoryRemoved = $true
    } catch { if(-not $taskFailure) { $taskFailure = 'OWNED_TEMP_CLEANUP_UNVERIFIED' } }
  }
  @{ launcherRevision='R3_COMPILED_WITH_MEMORY_EVIDENCE'; failure=$taskFailure; cleanup=$taskCleanup; outputDirectory=$taskRun; modelRequests=0; ownerServicesTouched=$false } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $taskRun 'launcher-result.json') -Encoding ASCII
}
Write-Host ('Evidence: ' + $taskRun)
if($taskFailure) { throw $taskFailure }
Write-Host 'Isolated integration checks and cleanup passed. This does not activate AI or complete its UI/quality gates.'
