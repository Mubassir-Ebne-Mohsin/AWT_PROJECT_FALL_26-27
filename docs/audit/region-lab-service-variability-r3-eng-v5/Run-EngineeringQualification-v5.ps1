param(
  [switch]$Execute
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if (-not $Execute) {
  throw 'EXECUTE_SWITCH_REQUIRED: Run only after separate owner authorization and activation of approval.engineering.json.'
}

if ([IntPtr]::Size -ne 8) {
  throw 'X64_POWERSHELL_REQUIRED'
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
$packetPath = Join-Path $scriptDir 'packet.json'
$approvalPath = Join-Path $scriptDir 'approval.engineering.json'
$attemptPath = Join-Path $scriptDir 'attempt.engineering.json'
$runsDir = Join-Path $scriptDir 'runs'

function Get-FileSha256Lower([string]$FilePath) {
  return (Get-FileHash -Algorithm SHA256 -LiteralPath $FilePath).Hash.ToLowerInvariant()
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

# ── PHASE 1: Pre-ledger verification (failures leave attempt UNUSED) ──
if (-not (Test-Path -LiteralPath $packetPath)) { throw 'PACKET_MISSING' }
if (-not (Test-Path -LiteralPath $approvalPath)) { throw 'APPROVAL_MISSING' }
if (Test-Path -LiteralPath $attemptPath) { throw 'ATTEMPT_ALREADY_CONSUMED' }

$packetSha = Get-FileSha256Lower $packetPath
$packet = Get-Content -LiteralPath $packetPath -Raw | ConvertFrom-Json
$approval = Get-Content -LiteralPath $approvalPath -Raw | ConvertFrom-Json

if ($packet.id -ne 'rl-sv-p1-r3-eng-screen5') { throw 'PACKET_ID_INVALID' }
if ($approval.authorized -ne $true -or $approval.physicalExecutionAuthorized -ne $true) { throw 'APPROVAL_NOT_AUTHORIZED' }
if ($approval.packetSha256 -ne $packetSha) { throw 'APPROVAL_PACKET_MISMATCH' }
if ($approval.attemptsAuthorized -ne 1 -or $approval.automaticRetry -ne $false) { throw 'APPROVAL_ATTEMPT_POLICY_INVALID' }

$dllPath = [string]$packet.v6Host.dllPath
$expectedDllSha = [string]$packet.v6Host.dllSha256
$nodePath = [string]$packet.runtime.nodeExe
$expectedNodeSha = [string]$packet.runtime.nodeSha256
$powerExe = [string]$packet.powerHelper.path
$expectedPowerSha = [string]$packet.powerHelper.sha256
$workerEntry = Join-Path $root ($packet.sources.workerEntry -replace '/', '\')
$expectedWorkerSha = [string]$packet.sources.workerEntrySha256
$tempRoot = [string]$packet.workingDirectory
$expectedSelfSha = [string]$packet.harness.sha256

if ((Get-FileSha256Lower $MyInvocation.MyCommand.Path) -ne $expectedSelfSha) { throw 'HARNESS_HASH_MISMATCH' }
if ((Get-FileSha256Lower $dllPath) -ne $expectedDllSha) { throw 'V6_DLL_HASH_MISMATCH' }
if ((Get-FileSha256Lower $nodePath) -ne $expectedNodeSha) { throw 'NODE_EXE_HASH_MISMATCH' }
if ((Get-FileSha256Lower $powerExe) -ne $expectedPowerSha) { throw 'POWER_HELPER_HASH_MISMATCH' }
if ((Get-FileSha256Lower $workerEntry) -ne $expectedWorkerSha) { throw 'WORKER_ENTRY_HASH_MISMATCH' }
if (Test-Path -LiteralPath $tempRoot) { throw 'TEMP_ROOT_ALREADY_EXISTS' }
Assert-NoReparseAncestors $tempRoot

$minBeforeMiB = [double]$packet.limits.minAvailableBeforeMiB
$minDuringMiB = [double]$packet.limits.minAvailableDuringMiB
$minCpus = [int]$packet.limits.minCpus
$totalWallMs = [int]$packet.limits.totalWorkTimeoutMs
$caseWallMs = [int]$packet.limits.caseWallTimeoutMs
$cleanupBudgetMs = [int]$packet.limits.cleanupTimeoutMs

$preRamMiB = Get-AvailableMiB
$logicalCpus = [int][Environment]::ProcessorCount
if ($preRamMiB -lt $minBeforeMiB) { throw ("PRELAUNCH_RAM_BELOW_2048:" + [math]::Round($preRamMiB, 2)) }
if ($logicalCpus -lt $minCpus) { throw ("PRELAUNCH_CPU_BELOW_4:" + $logicalCpus) }
$acStatus = Get-AcPowerStatus $powerExe
if ($acStatus -ne 'Online') { throw ("AC_POWER_NOT_ONLINE:" + $acStatus) }

# ── PHASE 2: Atomic attempt consumption ──
$runId = 'screen5-' + [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$startedAt = [DateTime]::UtcNow.ToString('o')
$attemptObj = [ordered]@{
  format = 'RL_SV_ENG_ATTEMPT_R3'
  runId = $runId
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

$runDir = Join-Path $runsDir $runId
[System.IO.Directory]::CreateDirectory($runDir) | Out-Null
[System.IO.Directory]::CreateDirectory($tempRoot) | Out-Null

# ── PHASE 3: Execute 4 engineering cases inside qualified V6 Win32 Job ──
$swTotal = [System.Diagnostics.Stopwatch]::StartNew()
$overallFailure = $null
$caseSummaries = New-Object System.Collections.Generic.List[object]
$minDuringObservedMiB = $preRamMiB
$physicalToken = [guid]::NewGuid().ToString('N')

try {
  $asm = [System.Reflection.Assembly]::LoadFrom($dllPath)
  $ownedTreeType = $asm.GetType('StressForge.RegionPilot.HostV6.OwnedTree', $true)

  $requiredFlags = [uint32]0x2308
  $requiredCommit = [uint64]268435456
  $requiredActive = [uint32]2

  foreach ($caseId in $packet.caseOrder) {
    if ($swTotal.ElapsedMilliseconds -gt $totalWallMs) { throw 'TOTAL_WORK_TIMEOUT' }
    $safeName = $caseId -replace '/', '_'
    $caseTemp = Join-Path $tempRoot $safeName
    $caseSave = Join-Path $runDir $safeName
    [System.IO.Directory]::CreateDirectory($caseTemp) | Out-Null
    [System.IO.Directory]::CreateDirectory($caseSave) | Out-Null

    $planJsonPath = Join-Path $caseTemp 'input.json'
    $stdoutPath = Join-Path $caseTemp 'stdout.ndjson'
    $stderrPath = Join-Path $caseTemp 'stderr.txt'
    $monitorPath = Join-Path $caseSave 'monitor.ndjson'
    $metaPath = Join-Path $caseSave 'case-meta.json'
    $monitorLines = New-Object System.Collections.Generic.List[string]
    $lastSampleMs = 0

    $planObj = & $nodePath -e "import('./calibration/region-lab/pilots/service-variability-r3-eng/eng-plan.mjs').then(m=>console.log(JSON.stringify(m.makeEngPlan(process.argv[1]))))" $caseId
    if ($LASTEXITCODE -ne 0) { throw ("PLAN_GEN_FAILED:" + $caseId) }

    $swCase = [System.Diagnostics.Stopwatch]::StartNew()
    $parentOriginNs = Get-NowNsString
    $inputPayload = '{"plan":' + $planObj + ',"handshake":{"parentOriginNs":"' + $parentOriginNs + '","handshakeStartParentNs":"' + $parentOriginNs + '"},"physicalEvidenceToken":"' + $physicalToken + '"}'
    [System.IO.File]::WriteAllText($planJsonPath, $inputPayload, $utf8NoBom)

    $monitorLines.Add((([ordered]@{ atMs = 0; phase = 'prelaunch'; availableMiB = [math]::Round((Get-AvailableMiB), 3); descendants = 0 }) | ConvertTo-Json -Compress))
    $tree = $ownedTreeType::CreateSuspended($nodePath, [string[]]@($workerEntry, $planJsonPath), $caseTemp, $caseTemp, $stdoutPath, $stderrPath, (New-CaseEnv $caseTemp), $expectedNodeSha, $caseWallMs, $cleanupBudgetMs)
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

      # Bracket ONLY the Win32 thread-resume handoff (excludes disk input write & SHA-256 hash).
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
        if ($swCase.ElapsedMilliseconds -gt $caseWallMs) { throw 'CASE_WALL_TIMEOUT' }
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
        caseId = $caseId
        physicalEvidenceToken = $physicalToken
        parentOriginNs = $parentOriginNs
        handshakeStartParentNs = $hsStartNs
        handshakeEndParentNs = $hsEndNs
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

      $caseSummaries.Add([ordered]@{
        caseId = $caseId
        exitCode = $exitCode
        timedOut = $timedOut
        activeAfter = $activeAfter
        maxActiveObserved = $maxActiveObserved
        pidsAfter = $pidsAfter
        tempRemoved = $tempRemoved
        durationMs = [math]::Round($swCase.Elapsed.TotalMilliseconds, 3)
        limitsFlags = ('0x' + $lim.Flags.ToString('x'))
      })
      if ($exitCode -ne 0 -or $timedOut -or $activeAfter -ne 0 -or $pidsAfter -ne 0 -or -not $tempRemoved) {
        throw ("CASE_FAILED:" + $caseId)
      }
    } finally {
      $tree.Dispose()
    }
  }
} catch {
  $overallFailure = $_.Exception.Message
} finally {
  $swTotal.Stop()
  $tempCleaned = $false
  try {
    if (Test-Path -LiteralPath $tempRoot) { Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction Stop }
    $tempCleaned = -not (Test-Path -LiteralPath $tempRoot)
  } catch {
    $tempCleaned = $false
    if ($null -eq $overallFailure) { $overallFailure = ('TEMP_CLEANUP_FAILED:' + $_.Exception.Message) }
  }
  $status = if ($null -eq $overallFailure -and $tempCleaned -and $caseSummaries.Count -eq 4) { 'PASS' } else { 'FAIL' }
  $resultObj = [ordered]@{
    format = 'RL_SV_ENG_SCREEN5_RESULT_1'
    runId = $runId
    status = $status
    failureReason = $overallFailure
    packetSha256 = $packetSha
    attemptConsumed = $true
    automaticRetry = $false
    engineeringValid = ($status -eq 'PASS')
    numericalAccepted = $false
    releaseAccepted = $false
    productionCalibrated = $false
    host = [ordered]@{
      prelaunchAvailableMiB = [math]::Round($preRamMiB, 3)
      minDuringAvailableMiB = [math]::Round($minDuringObservedMiB, 3)
      logicalCpus = $logicalCpus
      acStatus = $acStatus
    }
    timing = [ordered]@{
      totalDurationMs = [math]::Round($swTotal.Elapsed.TotalMilliseconds, 3)
    }
    cleanup = [ordered]@{ tempDirectoryRemoved = $tempCleaned }
    cases = $caseSummaries
  }
  [System.IO.File]::WriteAllText((Join-Path $runDir 'run-result.json'), (($resultObj | ConvertTo-Json -Depth 8) + "`n"), $utf8NoBom)
  Write-Output ($resultObj | ConvertTo-Json -Depth 8)
  if ($status -ne 'PASS') { exit 1 }
}
