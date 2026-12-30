param(
  [switch]$Execute,
  [ValidateSet('fit', 'heldout-1', 'heldout-2', 'heldout-3')]
  [string]$Batch = 'fit',
  [string]$RunId = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if (-not $Execute) {
  throw 'EXECUTE_SWITCH_REQUIRED: Run only after separate owner authorization and activation of approval.campaign.json.'
}

if ([IntPtr]::Size -ne 8) {
  throw 'X64_POWERSHELL_REQUIRED'
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
$packetPath = Join-Path $scriptDir 'packet.json'
$approvalPath = Join-Path $scriptDir 'approval.campaign.json'
$attemptPath = Join-Path $scriptDir ("attempt." + $Batch + ".json")
$runsDir = Join-Path $scriptDir 'runs'

function Get-FileSha256Lower([string]$FilePath) {
  return (Get-FileHash -Algorithm SHA256 -LiteralPath $FilePath).Hash.ToLowerInvariant()
}

function New-HexToken64 {
  $bytes = New-Object byte[] 32
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($bytes)
  } finally {
    $rng.Dispose()
  }
  return ([System.BitConverter]::ToString($bytes) -replace '-', '').ToLowerInvariant()
}

function Assert-NoReparseAncestors([string]$TargetPath) {
  $current = [System.IO.Path]::GetFullPath($TargetPath)
  while (-not [string]::IsNullOrEmpty($current)) {
    if (Test-Path -LiteralPath $current) {
      $attr = [System.IO.File]::GetAttributes($current)
      if (($attr -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw ("REPARSE_ANCESTOR:" + $current)
      }
    }
    $parent = [System.IO.Directory]::GetParent($current)
    if ($null -eq $parent) { break }
    $current = $parent.FullName
  }
}

function Get-AvailableMiB {
  $os = Get-CimInstance -ClassName Win32_OperatingSystem
  return ([double]$os.FreePhysicalMemory) / 1024.0
}

function Get-DirectoryBytes([string]$DirPath) {
  if (-not (Test-Path -LiteralPath $DirPath)) { return [int64]0 }
  $sum = [int64]0
  foreach ($f in [System.IO.Directory]::EnumerateFiles($DirPath, '*', [System.IO.SearchOption]::AllDirectories)) {
    $sum += (New-Object System.IO.FileInfo($f)).Length
  }
  return $sum
}

function Get-AcPowerStatus([string]$PowerExe) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $PowerExe
  $psi.UseShellExecute = $false
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true
  $proc = [System.Diagnostics.Process]::Start($psi)
  if (-not $proc.WaitForExit(5000)) {
    try { $proc.Kill() } catch {}
    throw 'POWER_PROBE_TIMEOUT'
  }
  $stdout = $proc.StandardOutput.ReadToEnd().Trim()
  if ($proc.ExitCode -ne 0) { throw ("POWER_PROBE_EXIT:" + $proc.ExitCode) }
  return $stdout
}

function Get-NowNsString {
  return ([long]([System.Diagnostics.Stopwatch]::GetTimestamp() * (1000000000.0 / [System.Diagnostics.Stopwatch]::Frequency))).ToString()
}

function New-CaseEnv([string]$CaseDir) {
  return [string[]]@(
    ('SystemRoot=' + [Environment]::GetEnvironmentVariable('SystemRoot')),
    ('WINDIR=' + [Environment]::GetEnvironmentVariable('WINDIR')),
    ('TEMP=' + $CaseDir),
    ('TMP=' + $CaseDir)
  )
}

# ── PHASE 1: Pre-ledger verification (failures leave batch attempt UNUSED) ──
if (-not (Test-Path -LiteralPath $packetPath)) { throw 'PACKET_MISSING' }
if (-not (Test-Path -LiteralPath $approvalPath)) { throw 'APPROVAL_MISSING' }
if (Test-Path -LiteralPath $attemptPath) { throw ("BATCH_ATTEMPT_ALREADY_CONSUMED:" + $Batch) }

$packetSha = Get-FileSha256Lower $packetPath
$packet = Get-Content -LiteralPath $packetPath -Raw | ConvertFrom-Json
$approval = Get-Content -LiteralPath $approvalPath -Raw | ConvertFrom-Json

if ($packet.id -ne 'rl-sv-p1-campaign-r1') { throw 'PACKET_ID_INVALID' }
if ($approval.authorized -ne $true -or $approval.physicalExecutionAuthorized -ne $true) { throw 'APPROVAL_NOT_AUTHORIZED' }
if ($approval.packetSha256 -ne $packetSha) { throw 'APPROVAL_PACKET_MISMATCH' }
if ($approval.attemptsAuthorized -lt 1 -or $approval.automaticRetry -ne $false) { throw 'APPROVAL_ATTEMPT_POLICY_INVALID' }
if ($approval.authorizedBatches -notcontains $Batch) { throw ("BATCH_NOT_AUTHORIZED:" + $Batch) }

$dllPath = [string]$packet.v6Host.dllPath
$expectedDllSha = [string]$packet.v6Host.dllSha256
$nodePath = [string]$packet.runtime.nodeExe
$expectedNodeSha = [string]$packet.runtime.nodeSha256
$powerExe = [string]$packet.powerHelper.path
$expectedPowerSha = [string]$packet.powerHelper.sha256
$workerEntry = Join-Path $root ($packet.sources.campaignWorker -replace '/', '\')
$expectedWorkerSha = [string]$packet.sources.campaignWorkerSha256
$evaluatorEntry = Join-Path $root ($packet.sources.campaignEvaluator -replace '/', '\')
$expectedEvaluatorSha = [string]$packet.sources.campaignEvaluatorSha256
$cliEntry = Join-Path $root ($packet.sources.campaignCli -replace '/', '\')
$expectedCliSha = [string]$packet.sources.campaignCliSha256
$expectedSelfSha = [string]$packet.harness.sha256
$tempRoot = Join-Path ([string]$packet.workingDirectoryRoot) $Batch

if ((Get-FileSha256Lower $MyInvocation.MyCommand.Path) -ne $expectedSelfSha) { throw 'HARNESS_HASH_MISMATCH' }
if ((Get-FileSha256Lower $dllPath) -ne $expectedDllSha) { throw 'V6_DLL_HASH_MISMATCH' }
if ((Get-FileSha256Lower $nodePath) -ne $expectedNodeSha) { throw 'NODE_EXE_HASH_MISMATCH' }
if ((Get-FileSha256Lower $powerExe) -ne $expectedPowerSha) { throw 'POWER_HELPER_HASH_MISMATCH' }
if ((Get-FileSha256Lower $workerEntry) -ne $expectedWorkerSha) { throw 'CAMPAIGN_WORKER_HASH_MISMATCH' }
if ((Get-FileSha256Lower $evaluatorEntry) -ne $expectedEvaluatorSha) { throw 'CAMPAIGN_EVALUATOR_HASH_MISMATCH' }
if ((Get-FileSha256Lower $cliEntry) -ne $expectedCliSha) { throw 'CAMPAIGN_CLI_HASH_MISMATCH' }
if (Test-Path -LiteralPath $tempRoot) { throw 'TEMP_ROOT_ALREADY_EXISTS' }
Assert-NoReparseAncestors $tempRoot

if ($Batch -eq 'fit') {
  if ([string]::IsNullOrWhiteSpace($RunId)) {
    $RunId = 'campaign-r1-' + [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
  }
  $runDir = Join-Path $runsDir $RunId
  if (Test-Path -LiteralPath $runDir) { throw 'RUN_DIR_ALREADY_EXISTS' }
} else {
  if ([string]::IsNullOrWhiteSpace($RunId)) { throw 'RUN_ID_REQUIRED_FOR_HELDOUT_BATCH' }
  $runDir = Join-Path $runsDir $RunId
  if (-not (Test-Path -LiteralPath $runDir)) { throw 'RUN_DIR_MISSING' }
  $fitCPath = Join-Path $runDir 'fit-C.json'
  $fitVPath = Join-Path $runDir 'fit-V.json'
  if (-not (Test-Path -LiteralPath $fitCPath) -or -not (Test-Path -LiteralPath $fitVPath)) {
    throw 'FROZEN_FITS_MISSING_RUN_FIT_BATCH_FIRST'
  }
}

$minBeforeMiB = [double]$packet.limits.minAvailableBeforeMiB
$minDuringMiB = [double]$packet.limits.minAvailableDuringMiB
$minCpus = [int]$packet.limits.minCpus
$cellWallMs = [int]$packet.limits.cellWallTimeoutMs
$cleanupBudgetMs = [int]$packet.limits.cleanupTimeoutMs
$maxArtifactBytes = [int64]$packet.limits.maxTotalArtifactBytes

$preRamMiB = Get-AvailableMiB
$logicalCpus = [int][Environment]::ProcessorCount
if ($preRamMiB -lt $minBeforeMiB) { throw ("PRELAUNCH_RAM_BELOW_2048:" + [math]::Round($preRamMiB, 2)) }
if ($logicalCpus -lt $minCpus) { throw ("PRELAUNCH_CPU_BELOW_4:" + $logicalCpus) }
$acStatus = Get-AcPowerStatus $powerExe
if ($acStatus -ne 'Online') { throw ("AC_POWER_NOT_ONLINE:" + $acStatus) }

$batchCells = @($packet.batchSchedule.$Batch)
if ($batchCells.Count -eq 0) { throw ("EMPTY_BATCH:" + $Batch) }

# ── PHASE 2: Atomic per-batch attempt consumption ──
$startedAt = [DateTime]::UtcNow.ToString('o')
$attemptObj = [ordered]@{
  format = 'RL_SV_CAMPAIGN_BATCH_ATTEMPT_R1'
  batch = $Batch
  runId = $RunId
  packetSha256 = $packetSha
  startedAt = $startedAt
  attemptConsumed = $true
  automaticRetry = $false
}
$attemptBytes = $utf8NoBom.GetBytes(($attemptObj | ConvertTo-Json -Depth 4) + "`n")
$attemptStream = [System.IO.File]::Open($attemptPath, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
try {
  $attemptStream.Write($attemptBytes, 0, $attemptBytes.Length)
  $attemptStream.Flush()
} finally {
  $attemptStream.Dispose()
}

[System.IO.Directory]::CreateDirectory($runDir) | Out-Null
[System.IO.Directory]::CreateDirectory($tempRoot) | Out-Null

# ── PHASE 3: Execute cells inside qualified V6 Win32 Job ──
$swBatch = [System.Diagnostics.Stopwatch]::StartNew()
$overallFailure = $null
$cellSummaries = New-Object System.Collections.Generic.List[object]
$minDuringObservedMiB = $preRamMiB

try {
  $asm = [System.Reflection.Assembly]::LoadFrom($dllPath)
  $ownedTreeType = $asm.GetType('StressForge.RegionPilot.HostV6.OwnedTree', $true)

  $requiredFlags = [uint32]0x2308
  $requiredCommit = [uint64]268435456
  $requiredActive = [uint32]2

  foreach ($cellId in $batchCells) {
    $safeName = $cellId -replace '/', '_'
    $caseTemp = Join-Path $tempRoot $safeName
    $caseSave = Join-Path $runDir $safeName
    if (Test-Path -LiteralPath $caseSave) { throw ("CELL_DIR_ALREADY_EXISTS:" + $cellId) }
    [System.IO.Directory]::CreateDirectory($caseTemp) | Out-Null
    [System.IO.Directory]::CreateDirectory($caseSave) | Out-Null

    $planJsonPath = Join-Path $caseTemp 'input.json'
    $savedPlanPath = Join-Path $caseSave 'plan.json'
    $stdoutPath = Join-Path $caseTemp 'stdout.ndjson'
    $stderrPath = Join-Path $caseTemp 'stderr.txt'
    $monitorPath = Join-Path $caseSave 'monitor.ndjson'
    $metaPath = Join-Path $caseSave 'case-meta.json'
    $collectionPath = Join-Path $caseSave 'collection.json'
    $monitorLines = New-Object System.Collections.Generic.List[string]
    $lastSampleMs = 0

    $physicalToken = New-HexToken64
    $parentOriginNs = Get-NowNsString
    $makePlanArgs = @($cliEntry, '--make-plan', '--cell', $cellId, '--out', $planJsonPath, '--token', $physicalToken, '--origin-ns', $parentOriginNs)
    if ($cellId.StartsWith('heldout/')) {
      $family = $cellId.Split('/')[1]
      $fitPath = Join-Path $runDir ("fit-" + $family + ".json")
      $makePlanArgs += @('--fit', $fitPath)
    }
    $makePlanOut = & $nodePath @makePlanArgs
    if ($LASTEXITCODE -ne 0) { throw ("PLAN_GEN_FAILED:" + $cellId) }
    Copy-Item -LiteralPath $planJsonPath -Destination $savedPlanPath -Force

    $swCase = [System.Diagnostics.Stopwatch]::StartNew()
    $monitorLines.Add((([ordered]@{ atMs = 0; phase = 'prelaunch'; availableMiB = [math]::Round((Get-AvailableMiB), 3); descendants = 0 }) | ConvertTo-Json -Compress))
    $tree = $ownedTreeType::CreateSuspended($nodePath, [string[]]@($workerEntry, $planJsonPath), $caseTemp, $caseTemp, $stdoutPath, $stderrPath, (New-CaseEnv $caseTemp), $expectedNodeSha, $cellWallMs, $cleanupBudgetMs)
    $lim = $null
    $hsStartNs = $null
    $hsEndNs = $null
    $maxActiveObserved = 0
    try {
      $lim = $tree.GetLimits()
      if ($lim.Flags -ne $requiredFlags -or $lim.JobCommitBytes -ne $requiredCommit -or $lim.ProcessCommitBytes -ne $requiredCommit -or $lim.ActiveProcessLimit -ne $requiredActive) {
        throw 'JOB_LIMIT_READBACK_MISMATCH'
      }
      $lastSampleMs = [math]::Max($lastSampleMs + 1, [int]$swCase.ElapsedMilliseconds)
      $monitorLines.Add((([ordered]@{ atMs = $lastSampleMs; phase = 'handshake'; availableMiB = [math]::Round((Get-AvailableMiB), 3); descendants = 0 }) | ConvertTo-Json -Compress))

      # Bracket ONLY the Win32 thread-resume handoff.
      $hsStartNs = Get-NowNsString
      $tree.Resume()
      $hsEndNs = Get-NowNsString

      $lastSampleMs = [math]::Max($lastSampleMs + 1, [int]$swCase.ElapsedMilliseconds)
      $monitorLines.Add((([ordered]@{ atMs = $lastSampleMs; phase = 'running'; availableMiB = [math]::Round((Get-AvailableMiB), 3); descendants = 0 }) | ConvertTo-Json -Compress))

      while (-not $tree.WaitForExit(400)) {
        $ramNow = Get-AvailableMiB
        if ($ramNow -lt $script:minDuringObservedMiB) { $script:minDuringObservedMiB = $ramNow }
        $act = [int]$tree.ActiveProcesses
        if ($act -gt $maxActiveObserved) { $maxActiveObserved = $act }
        $lastSampleMs = [math]::Max($lastSampleMs + 1, [int]$swCase.ElapsedMilliseconds)
        $monitorLines.Add((([ordered]@{ atMs = $lastSampleMs; phase = 'running'; availableMiB = [math]::Round($ramNow, 3); descendants = [math]::Max(0, $act - 1) }) | ConvertTo-Json -Compress))
        if ($ramNow -lt $minDuringMiB) { throw ("DURING_RUN_RAM_BELOW_1536:" + [math]::Round($ramNow, 2)) }
        if ((Get-DirectoryBytes $runDir) -gt $maxArtifactBytes) { throw 'ARTIFACT_BUDGET_EXCEEDED' }
        if ($swCase.ElapsedMilliseconds -gt $cellWallMs) { throw 'CELL_WALL_TIMEOUT' }
      }
      $exitCode = $tree.ExitCode
      $timedOut = $tree.TimedOut
      $activeAfter = [int]$tree.ActiveProcesses
      $pidsAfter = $tree.ProcessIds.Length
      $tree.CloseVerified()

      $lastSampleMs = [math]::Max($lastSampleMs + 1, [int]$swCase.ElapsedMilliseconds)
      $monitorLines.Add((([ordered]@{ atMs = $lastSampleMs; phase = 'persisting'; availableMiB = [math]::Round((Get-AvailableMiB), 3); descendants = 0 }) | ConvertTo-Json -Compress))
      Copy-Item -LiteralPath $stdoutPath -Destination (Join-Path $caseSave 'stdout.ndjson') -Force
      Copy-Item -LiteralPath $stderrPath -Destination (Join-Path $caseSave 'stderr.txt') -Force
      Remove-Item -LiteralPath $caseTemp -Recurse -Force -ErrorAction Stop
      $tempRemoved = -not (Test-Path -LiteralPath $caseTemp)
      $lastSampleMs = [math]::Max($lastSampleMs + 1, [int]$swCase.ElapsedMilliseconds)
      $monitorLines.Add((([ordered]@{ atMs = $lastSampleMs; phase = 'cleanup'; availableMiB = [math]::Round((Get-AvailableMiB), 3); descendants = 0 }) | ConvertTo-Json -Compress))
      $lastSampleMs = [math]::Max($lastSampleMs + 1, [int]$swCase.ElapsedMilliseconds)
      $monitorLines.Add((([ordered]@{ atMs = $lastSampleMs; phase = 'complete'; availableMiB = [math]::Round((Get-AvailableMiB), 3); descendants = 0 }) | ConvertTo-Json -Compress))
      [System.IO.File]::WriteAllText($monitorPath, (($monitorLines -join "`n") + "`n"), $utf8NoBom)

      $metaObj = [ordered]@{
        cellId = $cellId
        v6DllSha256 = $expectedDllSha
        physicalEvidenceToken = $physicalToken
        parentOriginNs = $parentOriginNs
        handshakeStartParentNs = $hsStartNs
        handshakeEndParentNs = $hsEndNs
        acStatus = $acStatus
        logicalCpus = $logicalCpus
        exitCode = $exitCode
        timedOut = $timedOut
        activeAfter = $activeAfter
        maxActiveObserved = $maxActiveObserved
        pidsAfter = $pidsAfter
        tempRemoved = $tempRemoved
        durationMs = [math]::Round($swCase.Elapsed.TotalMilliseconds, 3)
        limits = [ordered]@{
          flags = ('0x' + $lim.Flags.ToString('x'))
          jobCommitBytes = $lim.JobCommitBytes
          processCommitBytes = $lim.ProcessCommitBytes
          activeProcessLimit = $lim.ActiveProcessLimit
          peakJobCommitBytes = $lim.PeakJobCommitBytes
          peakProcessCommitBytes = $lim.PeakProcessCommitBytes
        }
      }
      [System.IO.File]::WriteAllText($metaPath, (($metaObj | ConvertTo-Json -Depth 5) + "`n"), $utf8NoBom)

      if ($exitCode -ne 0 -or $timedOut -or $activeAfter -ne 0 -or $pidsAfter -ne 0 -or -not $tempRemoved) {
        throw ("CELL_RUNTIME_FAILED:" + $cellId)
      }

      $collectOut = & $nodePath $cliEntry --collect-cell --plan $savedPlanPath --stdout (Join-Path $caseSave 'stdout.ndjson') --monitor $monitorPath --host $metaPath --out $collectionPath
      if ($LASTEXITCODE -ne 0) { throw ("CELL_COLLECTION_FAILED:" + $cellId) }
      $collectParsed = $collectOut | ConvertFrom-Json
      if (@($collectParsed.failures).Count -ne 0) {
        throw ("CELL_ENGINEERING_FAILED:" + $cellId + ":" + (@($collectParsed.failures) -join ','))
      }

      $cellSummaries.Add([ordered]@{
        cellId = $cellId
        captureHash = $collectParsed.captureHash
        exitCode = $exitCode
        activeAfter = $activeAfter
        pidsAfter = $pidsAfter
        tempRemoved = $tempRemoved
        durationMs = [math]::Round($swCase.Elapsed.TotalMilliseconds, 3)
      })
    } finally {
      $tree.Dispose()
    }
  }

  if ($Batch -eq 'fit') {
    $fitCPlan = Join-Path $runDir 'fit_C\plan.json'
    $fitCCol = Join-Path $runDir 'fit_C\collection.json'
    $fitVPlan = Join-Path $runDir 'fit_V\plan.json'
    $fitVCol = Join-Path $runDir 'fit_V\collection.json'
    $freezeOut = & $nodePath $cliEntry --freeze-fits --fit-c-plan $fitCPlan --fit-c-col $fitCCol --fit-v-plan $fitVPlan --fit-v-col $fitVCol --out-dir $runDir
    if ($LASTEXITCODE -ne 0) { throw 'FREEZE_FITS_FAILED' }
  }

  if ($Batch -eq 'heldout-3') {
    $reportPath = Join-Path $runDir 'campaign-report.json'
    $evalOut = & $nodePath $cliEntry --evaluate --run-dir $runDir --out $reportPath
    if ($LASTEXITCODE -ne 0) { throw 'CAMPAIGN_EVALUATION_FAILED' }
  }
} catch {
  $overallFailure = $_.Exception.Message
} finally {
  $swBatch.Stop()
  $tempCleaned = $false
  try {
    if (Test-Path -LiteralPath $tempRoot) { Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction Stop }
    $tempCleaned = -not (Test-Path -LiteralPath $tempRoot)
  } catch {
    $tempCleaned = $false
    if ($null -eq $overallFailure) { $overallFailure = ('TEMP_CLEANUP_FAILED:' + $_.Exception.Message) }
  }
  $status = if ($null -eq $overallFailure -and $tempCleaned -and $cellSummaries.Count -eq $batchCells.Count) { 'PASS' } else { 'FAIL' }
  $resultObj = [ordered]@{
    format = 'RL_SV_CAMPAIGN_BATCH_RESULT_R1'
    batch = $Batch
    runId = $RunId
    status = $status
    failureReason = $overallFailure
    packetSha256 = $packetSha
    attemptConsumed = $true
    automaticRetry = $false
    releaseAccepted = $false
    productionCalibrated = $false
    host = [ordered]@{
      prelaunchAvailableMiB = [math]::Round($preRamMiB, 3)
      minDuringAvailableMiB = [math]::Round($minDuringObservedMiB, 3)
      logicalCpus = $logicalCpus
      acStatus = $acStatus
    }
    timing = [ordered]@{
      totalDurationMs = [math]::Round($swBatch.Elapsed.TotalMilliseconds, 3)
    }
    cleanup = [ordered]@{ tempDirectoryRemoved = $tempCleaned }
    cells = $cellSummaries
  }
  [System.IO.File]::WriteAllText((Join-Path $runDir ("batch-" + $Batch + "-result.json")), (($resultObj | ConvertTo-Json -Depth 8) + "`n"), $utf8NoBom)
  Write-Output ($resultObj | ConvertTo-Json -Depth 8)
  if ($status -ne 'PASS') { exit 1 }
}
