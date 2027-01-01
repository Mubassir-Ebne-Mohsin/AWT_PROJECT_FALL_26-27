# Stage 5A R1.2 Windows PowerShell 5.1 x64 single-unit V6 Job host helper (INACTIVE REVISION).
# Executes ONE confirmatory physical capture inside the staged qualified V6 Win32 Job
# via OwnedTree::CreateSuspended (NOT V6WatchdogBroker.exe, which hardcodes a 45 s offline timeout).
# Replaces synchronous WMI RPC (Get-CimInstance) with direct .NET GAC ComputerInfo.AvailablePhysicalMemory
# (~0.19 ms steady-state) and uses sample-safe default MonitorIntervalMs = 450 (<= 700 samples at 300 s).
# Preserves mandatory UnitId, RunNonce, and ExpectedPacketSha binding fields in v6-unit-result.json.
# DO NOT execute during offline verification.
param(
  [Parameter(Mandatory = $true)][string]$PayloadPath,
  [Parameter(Mandatory = $true)][string]$WorkerScript,
  [Parameter(Mandatory = $true)][string]$NodeExePath,
  [Parameter(Mandatory = $true)][string]$V6DllPath,
  [Parameter(Mandatory = $true)][string]$PowerHelperPath,
  [Parameter(Mandatory = $true)][string]$OwnedDir,
  [Parameter(Mandatory = $true)][string]$StdoutPath,
  [Parameter(Mandatory = $true)][string]$StderrPath,
  [Parameter(Mandatory = $true)][string]$ResultPath,
  [Parameter(Mandatory = $true)][string]$ExpectedNodeSha,
  [Parameter(Mandatory = $true)][string]$ExpectedDllSha,
  [Parameter(Mandatory = $true)][string]$ExpectedPowerSha,
  [Parameter(Mandatory = $true)][string]$ExpectedWorkerSha,
  [Parameter(Mandatory = $true)][string]$UnitId,
  [Parameter(Mandatory = $true)][string]$RunNonce,
  [Parameter(Mandatory = $true)][string]$ExpectedPacketSha,
  [int]$WorkTimeoutMs = 300000,
  [int]$CleanupTimeoutMs = 30000,
  [double]$MinBeforeMiB = 2048,
  [double]$MinDuringMiB = 1536,
  [uint64]$MaxPeakJobCommitBytes = 201326592,
  [int]$MonitorIntervalMs = 450,
  [switch]$AcRequired
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if ([IntPtr]::Size -ne 8) {
  throw 'X64_POWERSHELL_REQUIRED'
}

$PinnedV6DllSha = 'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a'
$PinnedNodeSha = '58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f'
$PinnedPowerSha = '78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91'
$RequiredFlags = [uint32]0x2308
$RequiredCommitBytes = [uint64]268435456
$RequiredActiveProcessLimit = [uint32]2
$MaxAllowedWorkTimeoutMs = 300000
$MaxAllowedCleanupTimeoutMs = 30000
$MinAllowedDuringMiB = 1536.0
$MinAllowedBeforeMiB = 2048.0
$MaxAllowedPeakCommitBytes = [uint64]201326592
$MaxAllowedMonitorIntervalMs = 500
$MaxAllowedMonitorGapMs = 1000.0
$MinLogicalCpus = 4

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Assert-Hex64Lower([string]$Value, [string]$Label) {
  if ($Value -notmatch '^[a-f0-9]{64}$') {
    throw ("INVALID_SHA256_FORMAT:" + $Label)
  }
}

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

function Assert-InsideDirectory([string]$BaseDir, [string]$CandidatePath, [string]$Label) {
  $fullBase = [System.IO.Path]::GetFullPath($BaseDir).TrimEnd('\') + '\'
  $fullCandidate = [System.IO.Path]::GetFullPath($CandidatePath)
  if (-not $fullCandidate.StartsWith($fullBase, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw ("PATH_OUTSIDE_OWNED_DIR:" + $Label + ":" + $fullCandidate)
  }
}

[void][System.Reflection.Assembly]::Load('Microsoft.VisualBasic, Version=10.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a')
$script:ComputerInfo = New-Object Microsoft.VisualBasic.Devices.ComputerInfo

function Get-AvailableMiB {
  return ([double]$script:ComputerInfo.AvailablePhysicalMemory) / 1048576.0
}

function Get-NowNsString {
  return ([long]([System.Diagnostics.Stopwatch]::GetTimestamp() * (1000000000.0 / [System.Diagnostics.Stopwatch]::Frequency))).ToString()
}

function Get-AcPowerStatus([string]$PowerExe) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $PowerExe
  $psi.UseShellExecute = $false
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true
  $proc = [System.Diagnostics.Process]::Start($psi)
  try {
    if (-not $proc.WaitForExit(5000)) {
      try { $proc.Kill() } catch {}
      throw 'POWER_PROBE_TIMEOUT'
    }
    $stdout = $proc.StandardOutput.ReadToEnd().Trim()
    if ($proc.ExitCode -ne 0) {
      throw ("POWER_PROBE_EXIT:" + $proc.ExitCode)
    }
    return $stdout
  } finally {
    $proc.Dispose()
  }
}

function New-StrictUnitEnv([string]$CaseDir) {
  return [string[]]@(
    ('SystemRoot=' + [Environment]::GetEnvironmentVariable('SystemRoot')),
    ('WINDIR=' + [Environment]::GetEnvironmentVariable('WINDIR')),
    ('TEMP=' + $CaseDir),
    ('TMP=' + $CaseDir)
  )
}

# Validate parameter bounds and diagnostic binding identifiers before any filesystem or assembly work.
if ([string]::IsNullOrWhiteSpace($UnitId)) {
  throw 'UNIT_ID_REQUIRED'
}
Assert-Hex64Lower $RunNonce 'RunNonce'
Assert-Hex64Lower $ExpectedPacketSha 'ExpectedPacketSha'

if ($WorkTimeoutMs -lt 1 -or $WorkTimeoutMs -gt $MaxAllowedWorkTimeoutMs) {
  throw ("WORK_TIMEOUT_OUT_OF_BOUNDS:" + $WorkTimeoutMs)
}
if ($CleanupTimeoutMs -lt 1 -or $CleanupTimeoutMs -gt $MaxAllowedCleanupTimeoutMs) {
  throw ("CLEANUP_TIMEOUT_OUT_OF_BOUNDS:" + $CleanupTimeoutMs)
}
if ($MinBeforeMiB -lt $MinAllowedBeforeMiB) {
  throw ("MIN_BEFORE_MIB_OUT_OF_BOUNDS:" + $MinBeforeMiB)
}
if ($MinDuringMiB -lt $MinAllowedDuringMiB) {
  throw ("MIN_DURING_MIB_OUT_OF_BOUNDS:" + $MinDuringMiB)
}
if ($MaxPeakJobCommitBytes -lt 1 -or $MaxPeakJobCommitBytes -gt $MaxAllowedPeakCommitBytes) {
  throw ("MAX_PEAK_JOB_COMMIT_OUT_OF_BOUNDS:" + $MaxPeakJobCommitBytes)
}
if ($MonitorIntervalMs -lt 1 -or $MonitorIntervalMs -gt $MaxAllowedMonitorIntervalMs) {
  throw ("MONITOR_INTERVAL_OUT_OF_BOUNDS:" + $MonitorIntervalMs)
}

Assert-Hex64Lower $ExpectedNodeSha 'ExpectedNodeSha'
Assert-Hex64Lower $ExpectedDllSha 'ExpectedDllSha'
Assert-Hex64Lower $ExpectedPowerSha 'ExpectedPowerSha'
Assert-Hex64Lower $ExpectedWorkerSha 'ExpectedWorkerSha'

if ($ExpectedDllSha -ne $PinnedV6DllSha) { throw 'EXPECTED_V6_DLL_PIN_MISMATCH' }
if ($ExpectedNodeSha -ne $PinnedNodeSha) { throw 'EXPECTED_NODE_PIN_MISMATCH' }
if ($ExpectedPowerSha -ne $PinnedPowerSha) { throw 'EXPECTED_POWER_PIN_MISMATCH' }

# Verify NO reparse ancestors on every path.
foreach ($p in @($PayloadPath, $WorkerScript, $NodeExePath, $V6DllPath, $PowerHelperPath, $OwnedDir, $StdoutPath, $StderrPath, $ResultPath)) {
  Assert-NoReparseAncestors $p
}

Assert-InsideDirectory $OwnedDir $StdoutPath 'StdoutPath'
Assert-InsideDirectory $OwnedDir $StderrPath 'StderrPath'
if ([string]::Equals([System.IO.Path]::GetFullPath($StdoutPath), [System.IO.Path]::GetFullPath($StderrPath), [System.StringComparison]::OrdinalIgnoreCase)) {
  throw 'STDOUT_AND_STDERR_MUST_BE_DISTINCT'
}

# Verify all 4 pinned SHA-256 hashes BEFORE loading V6 DLL.
$actualNodeSha = Get-FileSha256Lower $NodeExePath
if ($actualNodeSha -ne $ExpectedNodeSha) { throw ("NODE_EXE_HASH_MISMATCH:" + $actualNodeSha) }

$actualDllSha = Get-FileSha256Lower $V6DllPath
if ($actualDllSha -ne $ExpectedDllSha) { throw ("V6_DLL_HASH_MISMATCH:" + $actualDllSha) }

$actualPowerSha = Get-FileSha256Lower $PowerHelperPath
if ($actualPowerSha -ne $ExpectedPowerSha) { throw ("POWER_HELPER_HASH_MISMATCH:" + $actualPowerSha) }

$actualWorkerSha = Get-FileSha256Lower $WorkerScript
if ($actualWorkerSha -ne $ExpectedWorkerSha) { throw ("WORKER_SCRIPT_HASH_MISMATCH:" + $actualWorkerSha) }

# Pre-launch host checks: CPU, RAM, AC power.
$logicalCpus = [int][Environment]::ProcessorCount
if ($logicalCpus -lt $MinLogicalCpus) {
  throw ("LOW_LOGICAL_CPUS:" + $logicalCpus)
}
$prelaunchAvailableMiB = Get-AvailableMiB
if ($prelaunchAvailableMiB -lt $MinBeforeMiB) {
  throw ("PRELAUNCH_RAM_BELOW_MIN:" + [math]::Round($prelaunchAvailableMiB, 2))
}
$acStatus = Get-AcPowerStatus $PowerHelperPath
# Confirmatory physical runs always require AC Online (even if -AcRequired is omitted).
if ($acStatus -ne 'Online') {
  throw ("AC_POWER_NOT_ONLINE:" + $acStatus)
}

if (-not (Test-Path -LiteralPath $OwnedDir)) {
  [System.IO.Directory]::CreateDirectory($OwnedDir) | Out-Null
}
Assert-NoReparseAncestors $OwnedDir

$resultDir = Split-Path -Parent $ResultPath
if (-not [string]::IsNullOrEmpty($resultDir) -and -not (Test-Path -LiteralPath $resultDir)) {
  [System.IO.Directory]::CreateDirectory($resultDir) | Out-Null
}
$stdoutCopyPath = $ResultPath + '.stdout.ndjson'
$stderrCopyPath = $ResultPath + '.stderr.txt'

$monitoring = New-Object System.Collections.Generic.List[object]
$minDuringObservedMiB = $prelaunchAvailableMiB
$maxMonitorGapMs = 0.0
$lastMonitorAtMs = 0.0
$maxActiveObserved = 0
$peakJobCommitObserved = [uint64]0
$peakProcessCommitObserved = [uint64]0
$hsStartNs = $null
$hsEndNs = $null
$exitCode = -1
$timedOut = $true
$terminationError = -1
$rootExited = $false
$activeAfter = -1
$pidsAfter = -1
$closeVerifiedOk = $false
$tempRemoved = $false
$workDurationMs = 0.0
$cleanupDurationMs = 0.0
$limFlagsHex = ''
$limJobCommit = [uint64]0
$limProcCommit = [uint64]0
$limActiveLimit = [uint32]0
$failureReason = $null

function Add-MonitorSample([double]$AtMs, [double]$RamMiB, [int]$Descendants) {
  if ($AtMs -le $script:lastMonitorAtMs -and $script:monitoring.Count -gt 0) {
    $AtMs = $script:lastMonitorAtMs + 1.0
  }
  if ($script:monitoring.Count -gt 0) {
    $gap = $AtMs - $script:lastMonitorAtMs
    if ($gap -gt $script:maxMonitorGapMs) { $script:maxMonitorGapMs = $gap }
  }
  $script:lastMonitorAtMs = $AtMs
  if ($RamMiB -lt $script:minDuringObservedMiB) { $script:minDuringObservedMiB = $RamMiB }
  $sample = [ordered]@{
    atMs = [math]::Round($AtMs, 3)
    availableMiB = [math]::Round($RamMiB, 3)
    descendants = $Descendants
  }
  $script:monitoring.Add($sample)
}

# Load qualified V6 DLL ONLY after all 4 pinned SHA-256 checks succeeded.
$asm = [System.Reflection.Assembly]::LoadFrom($V6DllPath)
$ownedTreeType = $asm.GetType('StressForge.RegionPilot.HostV6.OwnedTree', $true)

$strictEnv = New-StrictUnitEnv $OwnedDir
$childArgs = [string[]]@('--max-old-space-size=128', $WorkerScript, $PayloadPath)

$swWork = [System.Diagnostics.Stopwatch]::StartNew()
Add-MonitorSample 0.0 (Get-AvailableMiB) 0

$tree = $ownedTreeType::CreateSuspended(
  $NodeExePath,
  $childArgs,
  $OwnedDir,
  $OwnedDir,
  $StdoutPath,
  $StderrPath,
  $strictEnv,
  $ExpectedNodeSha,
  $WorkTimeoutMs,
  $CleanupTimeoutMs
)

$swCleanup = New-Object System.Diagnostics.Stopwatch
try {
  $lim = $tree.GetLimits()
  if ($lim.Flags -ne $RequiredFlags -or
      $lim.JobCommitBytes -ne $RequiredCommitBytes -or
      $lim.ProcessCommitBytes -ne $RequiredCommitBytes -or
      $lim.ActiveProcessLimit -ne $RequiredActiveProcessLimit) {
    throw 'JOB_LIMIT_READBACK_MISMATCH'
  }
  $limFlagsHex = '0x' + $lim.Flags.ToString('x')
  $limJobCommit = [uint64]$lim.JobCommitBytes
  $limProcCommit = [uint64]$lim.ProcessCommitBytes
  $limActiveLimit = [uint32]$lim.ActiveProcessLimit
  if ($lim.PeakJobCommitBytes -gt $peakJobCommitObserved) { $peakJobCommitObserved = [uint64]$lim.PeakJobCommitBytes }
  if ($lim.PeakProcessCommitBytes -gt $peakProcessCommitObserved) { $peakProcessCommitObserved = [uint64]$lim.PeakProcessCommitBytes }

  Add-MonitorSample ([double]$swWork.Elapsed.TotalMilliseconds) (Get-AvailableMiB) 0

  # Bracket ONLY the Win32 thread-resume handoff with monotonic Stopwatch timestamps.
  $hsStartNs = Get-NowNsString
  $tree.Resume()
  $hsEndNs = Get-NowNsString

  Add-MonitorSample ([double]$swWork.Elapsed.TotalMilliseconds) (Get-AvailableMiB) 0

  while (-not $tree.WaitForExit($MonitorIntervalMs)) {
    $elapsedNow = [double]$swWork.Elapsed.TotalMilliseconds
    $ramNow = Get-AvailableMiB
    $act = [int]$tree.ActiveProcesses
    if ($act -gt $maxActiveObserved) { $maxActiveObserved = $act }
    $limNow = $tree.GetLimits()
    if ($limNow.PeakJobCommitBytes -gt $peakJobCommitObserved) { $peakJobCommitObserved = [uint64]$limNow.PeakJobCommitBytes }
    if ($limNow.PeakProcessCommitBytes -gt $peakProcessCommitObserved) { $peakProcessCommitObserved = [uint64]$limNow.PeakProcessCommitBytes }

    Add-MonitorSample $elapsedNow $ramNow ([math]::Max(0, $act - 1))

    if ($ramNow -lt $MinDuringMiB) {
      throw ("DURING_RUN_RAM_BELOW_MIN:" + [math]::Round($ramNow, 2))
    }
    if ($maxMonitorGapMs -gt $MaxAllowedMonitorGapMs) {
      throw ("MONITOR_GAP_EXCEEDED:" + [math]::Round($maxMonitorGapMs, 2))
    }
    if ($peakJobCommitObserved -gt $MaxPeakJobCommitBytes) {
      throw ("PEAK_JOB_COMMIT_EXCEEDED:" + $peakJobCommitObserved)
    }
    if ($elapsedNow -gt $WorkTimeoutMs) {
      throw ("CELL_WALL_TIMEOUT:" + [math]::Round($elapsedNow, 2))
    }
  }

  $swWork.Stop()
  $workDurationMs = [double]$swWork.Elapsed.TotalMilliseconds

  $limEnd = $tree.GetLimits()
  if ($limEnd.PeakJobCommitBytes -gt $peakJobCommitObserved) { $peakJobCommitObserved = [uint64]$limEnd.PeakJobCommitBytes }
  if ($limEnd.PeakProcessCommitBytes -gt $peakProcessCommitObserved) { $peakProcessCommitObserved = [uint64]$limEnd.PeakProcessCommitBytes }

  $exitCode = [int]$tree.ExitCode
  $timedOut = [bool]$tree.TimedOut
  $terminationError = [int]$tree.TerminationError
  $rootExited = [bool]$tree.RootExited
  $activeAfter = [int]$tree.ActiveProcesses
  $pidsAfter = [int]$tree.ProcessIds.Length

  $swCleanup.Start()
  $tree.CloseVerified()
  $closeVerifiedOk = $true
  Add-MonitorSample ($workDurationMs + [double]$swCleanup.Elapsed.TotalMilliseconds) (Get-AvailableMiB) 0
} catch {
  $failureReason = $_.Exception.Message
  if ($swWork.IsRunning) {
    $swWork.Stop()
    $workDurationMs = [double]$swWork.Elapsed.TotalMilliseconds
  }
  if (-not $swCleanup.IsRunning) { $swCleanup.Start() }
} finally {
  if ($null -ne $tree) {
    $tree.Dispose()
  }
  if (Test-Path -LiteralPath $StdoutPath) {
    Copy-Item -LiteralPath $StdoutPath -Destination $stdoutCopyPath -Force
  }
  if (Test-Path -LiteralPath $StderrPath) {
    Copy-Item -LiteralPath $StderrPath -Destination $stderrCopyPath -Force
  }
  if (Test-Path -LiteralPath $OwnedDir) {
    Remove-Item -LiteralPath $OwnedDir -Recurse -Force -ErrorAction Stop
  }
  $tempRemoved = -not (Test-Path -LiteralPath $OwnedDir)
  if ($swCleanup.IsRunning) {
    $swCleanup.Stop()
    $cleanupDurationMs = [double]$swCleanup.Elapsed.TotalMilliseconds
  }
}

$jobEmptyVerified = ($activeAfter -eq 0 -and $pidsAfter -eq 0 -and $closeVerifiedOk)
$ok = ($null -eq $failureReason) -and
      ($exitCode -eq 0) -and
      (-not $timedOut) -and
      ($terminationError -eq 0) -and
      $rootExited -and
      $jobEmptyVerified -and
      $tempRemoved -and
      ($peakJobCommitObserved -le $MaxPeakJobCommitBytes) -and
      ($minDuringObservedMiB -ge $MinDuringMiB) -and
      ($maxMonitorGapMs -le $MaxAllowedMonitorGapMs) -and
      ($workDurationMs -le $WorkTimeoutMs) -and
      ($cleanupDurationMs -le $CleanupTimeoutMs)

$resultObj = [ordered]@{
  ok = $ok
  unitId = $UnitId
  runNonce = $RunNonce
  packetSha256 = $ExpectedPacketSha
  failureReason = $failureReason
  v6DllSha256 = $actualDllSha
  nodeExeSha256 = $actualNodeSha
  powerHelperSha256 = $actualPowerSha
  workerScriptSha256 = $actualWorkerSha
  limitsFlags = $limFlagsHex
  jobCommitBytes = $limJobCommit
  processCommitBytes = $limProcCommit
  activeProcessLimit = $limActiveLimit
  peakJobCommitBytes = $peakJobCommitObserved
  peakProcessCommitBytes = $peakProcessCommitObserved
  exitCode = $exitCode
  timedOut = $timedOut
  terminationError = $terminationError
  rootExited = $rootExited
  jobEmptyVerified = $jobEmptyVerified
  activeAfter = $activeAfter
  maxActiveObserved = $maxActiveObserved
  pidsAfter = $pidsAfter
  tempRemoved = $tempRemoved
  acStatus = $acStatus
  logicalCpus = $logicalCpus
  prelaunchAvailableMiB = [math]::Round($prelaunchAvailableMiB, 3)
  minDuringAvailableMiB = [math]::Round($minDuringObservedMiB, 3)
  maxMonitorGapMs = [math]::Round($maxMonitorGapMs, 3)
  workDurationMs = [math]::Round($workDurationMs, 3)
  cleanupDurationMs = [math]::Round($cleanupDurationMs, 3)
  handshakeStartParentNs = $hsStartNs
  handshakeEndParentNs = $hsEndNs
  stdoutCopyPath = if (Test-Path -LiteralPath $stdoutCopyPath) { $stdoutCopyPath } else { $null }
  stderrCopyPath = if (Test-Path -LiteralPath $stderrCopyPath) { $stderrCopyPath } else { $null }
  envVarsSet = @('SystemRoot', 'WINDIR', 'TEMP', 'TMP')
  childArgs = $childArgs
  monitoring = $monitoring
}

[System.IO.File]::WriteAllText($ResultPath, (($resultObj | ConvertTo-Json -Depth 8) + "`n"), $utf8NoBom)
if (-not $ok) {
  exit 1
}
