param([switch]$Execute)
$ErrorActionPreference = 'Stop'
$taskRepo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$taskBackend = Join-Path $taskRepo 'nest-boilerplate\nest-boilerplate'
$taskTools = Join-Path $taskBackend 'test\investigation-integration'
$taskNode = (Get-Command node -ErrorAction Stop).Source
$taskPgBin = 'C:\Program Files\PostgreSQL\17\bin'
$taskRunId = 'investigation-i1-' + [guid]::NewGuid().ToString('N')
$taskRun = Join-Path $PSScriptRoot ('runs\' + $taskRunId)
$taskTempBase = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$taskCluster = Join-Path $taskTempBase ('stressforge-' + $taskRunId)
$taskData = Join-Path $taskCluster 'data'
$taskConfig = Join-Path $taskRun 'config.json'
$taskRunner = $null
$taskPgStarted = $false
$taskFailure = $null
$taskCleanup = @{ hostProcessesStopped = $true; postgresStopped = $true; clusterDirectoryRemoved = $false }
New-Item -ItemType Directory -Path $taskRun -ErrorAction Stop | Out-Null
function Invoke-TaskProcess([string]$Exe, [string[]]$Arguments, [string]$Label, [int]$Seconds) {
  $info = New-Object Diagnostics.ProcessStartInfo
  $info.FileName = $Exe
  foreach($value in $Arguments) { if($value.Contains('"') -or $value.Contains([string][char]10) -or $value.Contains([string][char]13) -or $value.EndsWith('\')) { throw 'UNSAFE_NATIVE_ARGUMENT' } }
  $info.Arguments = (($Arguments | ForEach-Object { '"' + $_ + '"' }) -join ' ')
  $info.WorkingDirectory = $taskRun
  $info.UseShellExecute = $false; $info.CreateNoWindow = $true; $info.WindowStyle = 'Hidden'
  $info.RedirectStandardOutput = $true; $info.RedirectStandardError = $true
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
  $stdout = [IO.File]::Create((Join-Path $taskRun ($Label + '.stdout.log')))
  $stderr = [IO.File]::Create((Join-Path $taskRun ($Label + '.stderr.log')))
  try {
    if(-not $process.Start()) { throw 'PROCESS_START_FAILED' }
    $outCopy = $process.StandardOutput.BaseStream.CopyToAsync($stdout)
    $errCopy = $process.StandardError.BaseStream.CopyToAsync($stderr)
    if($Label -eq 'integration') { $script:taskRunner = $process }
    $watch = [Diagnostics.Stopwatch]::StartNew()
    while(-not $process.WaitForExit(500)) {
      if($watch.Elapsed.TotalSeconds -gt $Seconds -or $stdout.Length -gt 4194304 -or $stderr.Length -gt 4194304) {
        $process.Kill(); $process.WaitForExit(5000) | Out-Null; throw ('PROCESS_DEADLINE_OR_OUTPUT_LIMIT:' + $Label)
      }
    }
    $process.WaitForExit(); $outCopy.GetAwaiter().GetResult() | Out-Null; $errCopy.GetAwaiter().GetResult() | Out-Null
    if($stdout.Length -gt 4194304 -or $stderr.Length -gt 4194304) { throw ('PROCESS_OUTPUT_LIMIT:' + $Label) }
    return $process.ExitCode
  } finally { $stdout.Dispose(); $stderr.Dispose() }
}
function Assert-TaskResources([string]$Label) {
  $code = Invoke-TaskProcess $taskNode @('--max-old-space-size=128',(Join-Path $taskTools 'check.cjs'),'--resources') $Label 10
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
  $code = Invoke-TaskProcess $taskNode @('--max-old-space-size=384',(Join-Path $taskTools 'run.cjs'),$taskConfig) 'integration' 190
  if($code -ne 0) { throw 'INTEGRATION_FAILED_PRESERVE_EVIDENCE' }
  $result = Get-Content -LiteralPath (Join-Path $taskRun 'result.json') -Raw | ConvertFrom-Json
  if($result.status -ne 'INTEGRATION_PASSED' -or $result.resourceFailure -or @($result.tests | Where-Object status -eq 'PASS').Count -ne 12) { throw 'INCOMPLETE_INTEGRATION_EVIDENCE' }
} catch { $taskFailure = $_.Exception.Message }
finally {
  try {
    if($taskRunner -and (Test-Path -LiteralPath (Join-Path $taskRun 'host-pids.json'))) {
      foreach($owned in @(Get-Content -LiteralPath (Join-Path $taskRun 'host-pids.json') -Raw | ConvertFrom-Json)) {
        if($owned.parentPid -ne $taskRunner.Id -or $owned.config -ne $taskConfig -or $owned.script -ne (Join-Path $taskTools 'host.cjs')) { throw 'HOST_PID_RECEIPT_MISMATCH' }
        $observed = Get-CimInstance Win32_Process -Filter ('ProcessId=' + [int]$owned.pid) -ErrorAction Stop
        if($observed -and $observed.ParentProcessId -eq $taskRunner.Id -and $observed.CommandLine.Contains($taskConfig) -and $observed.CommandLine.Contains((Join-Path $taskTools 'host.cjs'))) {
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
  @{ failure=$taskFailure; cleanup=$taskCleanup; outputDirectory=$taskRun; modelRequests=0; ownerServicesTouched=$false } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $taskRun 'launcher-result.json') -Encoding ASCII
}
Write-Host ('Evidence: ' + $taskRun)
if($taskFailure) { throw $taskFailure }
Write-Host 'Isolated integration checks and cleanup passed. This does not activate AI or complete its UI/quality gates.'
